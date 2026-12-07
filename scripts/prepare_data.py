"""Export reproducible classroom network data for the linked views."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import NamedTemporaryFile

import networkx as nx


REPO_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = REPO_ROOT / "data" / "raw"
OUTPUT_FILE = REPO_ROOT / "web" / "data" / "centrality.json"
NODE_ID_COLUMN = "V.graph_to_share."
METRIC_COLUMNS = {
    "betweenness": "decile_betw_class",
    "eigenvector": "decile_eigen_class",
}
COMMUNITY_SEED = 42


def read_rows(filename: str, required_columns: set[str]) -> list[dict[str, str]]:
    path = RAW_DIR / filename
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = required_columns - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"{filename} is missing columns: {', '.join(sorted(missing))}")
        return list(reader)


def optional_int(value: str | None) -> int | None:
    if value is None or value.strip() in {"", "NA"}:
        return None
    return int(value)


def index_students(attributes: list[dict[str, str]]) -> dict:
    by_id = defaultdict(dict)
    for row in attributes:
        raw_id, class_id = row["id"], row["class_all"]
        if not raw_id or not class_id or class_id == "NA" or class_id in by_id[raw_id]:
            raise ValueError(f"Missing or duplicate student key: {(class_id, raw_id)!r}")
        by_id[raw_id][class_id] = row
    return by_id


def resolve_edges(edge_rows: list[dict[str, str]], by_id: dict, node_ids: dict) -> dict:
    edges_by_class = defaultdict(list)
    for row in edge_rows:
        source, target = row["from"], row["to"]
        source_records = by_id.get(source, {})
        target_records = by_id.get(target, {})
        # A repeated raw ID can identify different students in different classes.
        # Picks must stay in one class and agree with the released degree columns.
        classes = [
            class_id for class_id in source_records.keys() & target_records.keys()
            if (optional_int(source_records[class_id]["outdegree"]) or 0) > 0
            and (optional_int(target_records[class_id]["indegree"]) or 0) > 0
        ]
        if len(classes) != 1:
            raise ValueError(f"Cannot assign directed edge {source!r} -> {target!r} uniquely")
        class_id = classes[0]
        edges_by_class[class_id].append((node_ids[class_id, source], node_ids[class_id, target]))
    return edges_by_class


def rank_indegrees(indegrees: dict[str, int]) -> dict[str, int]:
    frequencies = Counter(indegrees.values())
    below = 0
    deciles = {}
    for value, count in sorted(frequencies.items()):
        # All ties share the average rank. Use integer arithmetic for the bin boundary.
        deciles[value] = 1 + (5 * (2 * below + count)) // len(indegrees)
        below += count
    return {node_id: deciles[degree] for node_id, degree in indegrees.items()}


def detect_communities(network: nx.Graph, class_id: str) -> dict[str, str]:
    if network.number_of_edges():
        groups = nx.community.louvain_communities(network, weight=None, seed=COMMUNITY_SEED)
    else:
        groups = [{node_id} for node_id in network]
    return {
        node_id: f"{class_id}:{number}"
        for number, group in enumerate(sorted(groups, key=min), start=1)
        for node_id in group
    }


def make_node(
    row: dict[str, str], node_id: str, indegree: int, indegree_decile: int,
    community_id: str, cross_community_ratio: float | None,
) -> dict:
    raw_perception = optional_int(row["centralidad"])
    perceived = None
    if raw_perception is not None:
        if raw_perception not in range(10, 101, 10):
            raise ValueError(f"Unexpected centralidad for student {node_id}")
        # This direction matches the published accuracy columns in Zenodo 17818469.
        perceived = 11 - raw_perception // 10

    actual_deciles = {
        "indegree": indegree_decile,
        **{metric: optional_int(row[column]) for metric, column in METRIC_COLUMNS.items()},
    }
    gaps = {}
    for metric, actual in actual_deciles.items():
        if actual is not None and not 1 <= actual <= 10:
            raise ValueError(f"Unexpected {metric} decile for student {node_id}")
        gaps[metric] = None if perceived is None or actual is None else perceived - actual

    return {
        "id": node_id,
        "rawId": row["id"],
        "classId": row["class_all"],
        "communityId": community_id,
        "indegree": indegree,
        "crossCommunityNeighborRatio": cross_community_ratio,
        "perceivedDecile": perceived,
        "actualDeciles": actual_deciles,
        "gaps": gaps,
    }


def build_class(class_id: str, rows: list[dict[str, str]], pairs: list, node_ids: dict) -> dict:
    graph = nx.DiGraph()
    graph.add_nodes_from(node_ids[class_id, row["id"]] for row in rows)
    graph.add_edges_from(pairs)
    if graph.number_of_edges() != len(pairs):
        raise ValueError(f"Duplicate directed edge in class {class_id}")

    indegrees = dict(graph.in_degree())
    indegree_deciles = rank_indegrees(indegrees)
    undirected = graph.to_undirected()
    communities = detect_communities(undirected, class_id)

    nodes = []
    for row in rows:
        node_id = node_ids[class_id, row["id"]]
        for column, observed in (("indegree", indegrees[node_id]), ("outdegree", graph.out_degree(node_id))):
            published = optional_int(row[column])
            if published is not None and observed != published:
                raise ValueError(f"Reconstructed {column} differs for student {node_id}")
        neighbors = list(undirected.neighbors(node_id))
        outside = sum(communities[neighbor] != communities[node_id] for neighbor in neighbors)
        nodes.append(make_node(
            row, node_id, indegrees[node_id], indegree_deciles[node_id], communities[node_id],
            outside / len(neighbors) if neighbors else None,
        ))

    return {
        "nodes": nodes,
        "edges": [{"source": source, "target": target} for source, target in pairs],
        "summary": {
            "classId": class_id,
            "nodeCount": len(nodes),
            "edgeCount": len(pairs),
            "selfRatingCount": sum(node["perceivedDecile"] is not None for node in nodes),
            "communityCount": len(set(communities.values())),
        },
    }


def write_dataset(dataset: dict, output_file: Path) -> None:
    output_file.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = None
    try:
        with NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=output_file.parent, delete=False
        ) as handle:
            temporary_path = Path(handle.name)
            json.dump(dataset, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write("\n")
        temporary_path.replace(output_file)
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--class-id", help="Export one class instead of all classes")
    parser.add_argument("--output", type=Path, default=OUTPUT_FILE, help="Output JSON path")
    args = parser.parse_args()

    graph_nodes = read_rows("graph_nodes.csv", {NODE_ID_COLUMN})
    edge_rows = read_rows("graph_edges.csv", {"from", "to"})
    attributes = read_rows(
        "node_level_data.csv",
        {"id", "class_all", "centralidad", "indegree", "outdegree", *METRIC_COLUMNS.values()},
    )
    by_id = index_students(attributes)
    graph_ids = {row[NODE_ID_COLUMN] for row in graph_nodes}
    edge_ids = {row[column] for row in edge_rows for column in ("from", "to")}
    unknown_students = set(by_id) - (graph_ids | edge_ids)
    if unknown_students:
        raise ValueError(f"Students missing from both graph tables: {sorted(unknown_students)}")

    # Preserve the prototype IDs wherever they are already unique in the source.
    node_ids = {
        (class_id, raw_id): raw_id if len(records) == 1 else f"{class_id}:{raw_id}"
        for raw_id, records in by_id.items() for class_id in records
    }
    edges_by_class = resolve_edges(edge_rows, by_id, node_ids)
    rows_by_class = defaultdict(list)
    for row in attributes:
        rows_by_class[row["class_all"]].append(row)

    class_ids = sorted(rows_by_class, key=int)
    if args.class_id is not None:
        if args.class_id not in rows_by_class:
            parser.error(f"unknown class ID: {args.class_id}")
        class_ids = [args.class_id]
    dataset = {"nodes": [], "edges": [], "classes": []}
    for class_id in class_ids:
        result = build_class(class_id, rows_by_class[class_id], edges_by_class[class_id], node_ids)
        dataset["nodes"].extend(result["nodes"])
        dataset["edges"].extend(result["edges"])
        dataset["classes"].append(result["summary"])

    write_dataset(dataset, args.output)
    rated_count = sum(node["perceivedDecile"] is not None for node in dataset["nodes"])
    print(f"{len(class_ids)} classes, {len(dataset['nodes'])} nodes, "
          f"{len(dataset['edges'])} edges, {rated_count} self-ratings")


if __name__ == "__main__":
    main()
