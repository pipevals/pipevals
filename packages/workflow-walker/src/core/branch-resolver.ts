import type { PipelineGraph, WalkerEdge } from "./graph-loader";

/**
 * Tracks which branches are active after branching nodes evaluate.
 * Used by the walker to decide which downstream nodes to enqueue.
 *
 * Which step types branch is determined by the `branches` flag in the
 * step registry — no type names are hardcoded here.
 */
export class BranchResolver {
  /**
   * Maps branching node ID → the active output handle (e.g. "true" or "false").
   */
  private activeHandles = new Map<string, string>();

  constructor(private readonly branchingTypes: ReadonlySet<string>) {}

  /**
   * Records which branch a node selected.
   */
  recordBranchResult(nodeId: string, branch: string) {
    this.activeHandles.set(nodeId, branch);
  }

  /**
   * Determines whether a node is ready to execute.
   * A node is ready when ALL of its active incoming edges have completed sources.
   *
   * An incoming edge is "active" if:
   * - Its source is NOT a branching type (always active), OR
   * - Its source IS a branching type AND the edge's sourceHandle matches the active branch
   *
   * An incoming edge is "inactive" (can be ignored) if:
   * - Its source IS a branching type AND the edge's sourceHandle does NOT match the active branch
   */
  isNodeReady(
    nodeId: string,
    graph: PipelineGraph,
    completedNodes: Set<string>,
    memo?: Map<string, boolean>,
  ): boolean {
    const incomingEdges = graph.incoming.get(nodeId) ?? [];

    if (incomingEdges.length === 0) return true;

    const activeEdges = incomingEdges.filter(
      (edge) =>
        this.isEdgeActive(edge, graph) &&
        this.isNodeReachable(edge.sourceNodeId, graph, completedNodes, memo),
    );

    if (activeEdges.length === 0) return false;

    return activeEdges.every((edge) => completedNodes.has(edge.sourceNodeId));
  }

  /**
   * Checks whether a node is reachable via any active path.
   * A node on an inactive conditional branch should never be enqueued.
   *
   * A node with incoming edges from branching nodes is gated by those edges:
   * it is reachable only through one of them, and its other incoming edges
   * only carry data. Otherwise an edge added to read upstream data would run
   * the node even when its branch was not taken.
   *
   * `memo` caches answers per node. It is only valid while `completedNodes`
   * and the recorded branches stay unchanged, so share one across the checks
   * of a single level and start a new one after the level settles. Without
   * it, every path back to an untaken branch is walked separately, which is
   * exponential in the depth of the skipped region.
   */
  isNodeReachable(
    nodeId: string,
    graph: PipelineGraph,
    completedNodes: Set<string>,
    memo: Map<string, boolean> = new Map(),
  ): boolean {
    const cached = memo.get(nodeId);
    if (cached !== undefined) return cached;

    const incomingEdges = graph.incoming.get(nodeId) ?? [];
    if (incomingEdges.length === 0) {
      memo.set(nodeId, true);
      return true;
    }

    const branchEdges = incomingEdges.filter((edge) =>
      this.isBranchingEdge(edge, graph),
    );
    const gatingEdges = branchEdges.length > 0 ? branchEdges : incomingEdges;

    // Provisional answer: a cycle back to this node is not a path to it.
    memo.set(nodeId, false);
    const reachable = gatingEdges.some(
      (edge) =>
        this.isEdgeActive(edge, graph) &&
        (completedNodes.has(edge.sourceNodeId) ||
          this.isNodeReachable(edge.sourceNodeId, graph, completedNodes, memo)),
    );
    memo.set(nodeId, reachable);
    return reachable;
  }

  /**
   * An edge is active if its source is not a branching type,
   * or if it is and the edge's handle matches the active branch.
   */
  private isEdgeActive(edge: WalkerEdge, graph: PipelineGraph): boolean {
    if (!this.isBranchingEdge(edge, graph)) return true;

    const activeBranch = this.activeHandles.get(edge.sourceNodeId);
    if (activeBranch === undefined) return true;

    return edge.sourceHandle === activeBranch;
  }

  private isBranchingEdge(edge: WalkerEdge, graph: PipelineGraph): boolean {
    const sourceNode = graph.nodeMap.get(edge.sourceNodeId);
    return !!sourceNode && this.branchingTypes.has(sourceNode.type);
  }
}
