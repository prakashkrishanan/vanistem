import { useId, useMemo } from "react";

function truncateLabel(text, max = 16) {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export default function DiagramGraph({
  nodes = [],
  edges = [],
  selectedNodeId = null,
  highlightedNodeIds = [],
  displayMode = "both",
  onSelectNode,
  compact = false,
}) {
  const uid = useId().replace(/:/g, "");
  const width = 720;
  const height = compact ? 300 : 410;
  const cx = width / 2;
  const cy = height / 2;

  const highlightedSet = useMemo(() => new Set(highlightedNodeIds || []), [highlightedNodeIds]);

  const positionedNodes = useMemo(() => {
    const count = nodes.length;
    if (count === 0) return [];
    if (count === 1) return [{ ...nodes[0], x: cx, y: cy, index: 0 }];
    const rx = compact ? 235 : count > 8 ? 275 : 240;
    const ry = compact ? 105 : count > 8 ? 152 : 138;
    return nodes.map((node, index) => {
      const angle = (2 * Math.PI * index) / count - Math.PI / 2;
      return { ...node, index, x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
    });
  }, [nodes, cx, cy, compact]);

  const nodePosById = useMemo(() => {
    const map = {};
    positionedNodes.forEach((n) => {
      map[n.id] = n;
    });
    return map;
  }, [positionedNodes]);

  const connectedNodeIds = useMemo(() => {
    const active = new Set();
    if (!selectedNodeId) return active;
    active.add(selectedNodeId);
    edges.forEach((e) => {
      if (e.source_id === selectedNodeId) active.add(e.target_id);
      if (e.target_id === selectedNodeId) active.add(e.source_id);
    });
    return active;
  }, [selectedNodeId, edges]);

  const hasFocus = Boolean(selectedNodeId) || highlightedSet.size > 0;
  if (!nodes.length) return <p className="muted">No extracted components to map.</p>;

  return (
    <div className={`graph-wrap ${compact ? "graph-compact" : ""}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="graph-svg"
        role="group"
        aria-label="Interactive spatial relationship graph of diagram parts. Use Tab and Enter to explore each part aloud."
      >
        <defs>
          <marker id={`arrow-${uid}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" className="graph-arrow" />
          </marker>
          <marker id={`arrow-active-${uid}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" className="graph-arrow-active" />
          </marker>
          <linearGradient id={`node-grad-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>

        <ellipse cx={cx} cy={cy} rx={compact ? 235 : 240} ry={compact ? 105 : 138} className="graph-orbit" />
        <ellipse cx={cx} cy={cy} rx={compact ? 118 : 120} ry={compact ? 52 : 68} className="graph-orbit-inner" />

        {edges.map((edge, idx) => {
          const src = nodePosById[edge.source_id];
          const dst = nodePosById[edge.target_id];
          if (!src || !dst) return null;

          const dx = dst.x - src.x;
          const dy = dst.y - src.y;
          const dist = Math.hypot(dx, dy) || 1;
          const x1 = src.x + (dx / dist) * Math.min(58, dist * 0.35);
          const y1 = src.y + (dy / dist) * Math.min(58, dist * 0.35);
          const x2 = dst.x - (dx / dist) * Math.min(62, dist * 0.35);
          const y2 = dst.y - (dy / dist) * Math.min(62, dist * 0.35);
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const curveX = mx + (cx - mx) * 0.22;
          const curveY = my + (cy - my) * 0.22;

          const isEdgeActive =
            edge.source_id === selectedNodeId ||
            edge.target_id === selectedNodeId ||
            (highlightedSet.has(edge.source_id) && highlightedSet.has(edge.target_id));
          const showLabel = !compact && (isEdgeActive || (!hasFocus && edges.length <= 7));

          return (
            <g key={`${edge.source_id}-${edge.target_id}-${idx}`} className={`graph-edge-group ${isEdgeActive ? "is-active" : hasFocus ? "is-dim" : ""}`}>
              <path
                d={`M ${x1} ${y1} Q ${curveX} ${curveY} ${x2} ${y2}`}
                className="graph-edge"
                markerEnd={`url(#${isEdgeActive ? `arrow-active-${uid}` : `arrow-${uid}`})`}
              />
              {showLabel && (
                <g transform={`translate(${(mx + curveX) / 2}, ${(my + curveY) / 2})`}>
                  <rect x="-54" y="-11" width="108" height="22" rx="11" className="graph-edge-pill" />
                  <text textAnchor="middle" dominantBaseline="central" className="graph-edge-label">
                    {truncateLabel(edge.relationship_en, 16)}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {positionedNodes.map((node) => {
          const isSelected = node.id === selectedNodeId;
          const isHighlighted = highlightedSet.has(node.id);
          const isNeighbor = connectedNodeIds.has(node.id);
          const isDim = hasFocus && !isSelected && !isHighlighted && !isNeighbor;
          const localShort = truncateLabel((node.label_local || node.label_en).split(" (")[0], 14);
          const enShort = truncateLabel(node.label_en, 16);
          const pillW = compact ? 132 : 148;
          const pillH = displayMode === "both" && !compact ? 54 : 42;

          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              className={`graph-node ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""} ${isDim ? "is-dim" : ""}`}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${node.label_en}, positioned at ${node.position_hint}. ${node.role_en}. Press Enter to inspect and hear aloud.`}
              onClick={() => onSelectNode?.(node)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectNode?.(node);
                }
              }}
            >
              <title>{node.label_local} — {node.position_hint}</title>
              {(isSelected || isHighlighted) && (
                <rect x={-pillW / 2 - 6} y={-pillH / 2 - 6} width={pillW + 12} height={pillH + 12} rx="18" className="graph-node-halo" />
              )}
              <rect
                x={-pillW / 2}
                y={-pillH / 2}
                width={pillW}
                height={pillH}
                rx="14"
                className="graph-node-rect"
                fill={isSelected ? `url(#node-grad-${uid})` : undefined}
              />
              <circle cx={-pillW / 2 + 14} cy={-pillH / 2 + 14} r="9" className="graph-node-index-bg" />
              <text x={-pillW / 2 + 14} y={-pillH / 2 + 14} textAnchor="middle" dominantBaseline="central" className="graph-node-index">
                {node.index + 1}
              </text>

              {displayMode === "local" ? (
                <text textAnchor="middle" dominantBaseline="central" className="graph-node-title">{localShort}</text>
              ) : displayMode === "english" || compact ? (
                <text textAnchor="middle" dominantBaseline="central" className="graph-node-title">{enShort}</text>
              ) : (
                <>
                  <text y="-7" textAnchor="middle" dominantBaseline="central" className="graph-node-title">{localShort}</text>
                  <text y="12" textAnchor="middle" dominantBaseline="central" className="graph-node-sub">{enShort}</text>
                </>
              )}
            </g>
          );
        })}

        {nodes.length > 1 && (
          <g transform={`translate(${cx}, ${cy})`} className="graph-center">
            <text textAnchor="middle" dominantBaseline="central" className="graph-center-text">
              {nodes.length} parts • {edges.length} links
            </text>
          </g>
        )}
      </svg>

      {highlightedSet.size > 0 && (
        <div className="graph-legend">
          <span className="legend-dot" />
          Highlighted nodes are directly referenced by the AI response
        </div>
      )}
    </div>
  );
}