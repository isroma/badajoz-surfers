"""The lap: route the raw node path through the waypoints, then resample, smooth and attribute it."""
from __future__ import annotations

import math
import re
from dataclasses import dataclass

import networkx as nx
import numpy as np
from scipy.ndimage import gaussian_filter1d

from osm import OSM, Geo
from shapely.geometry import LineString

from route import Corridor, build_graph, route_through

# Origin of the local frame: the node where Puente Real's south-east-bound carriageway leaves the
# Avenida de Elvas roundabout on the right bank (OSM node 1142046712). Kept when the lap moved to
# the other carriageway (issue #40) so that every coordinate stays where it was.
START_NODE = 1142046712
# The lap is routed from a node on Puente Real's NORTH-WEST-bound carriageway, on its land approach
# (the runner runs south-east on it, against the traffic).
ROUTE_START_NODE = 1766124521

# Ordered waypoints in the local frame (metres from the start, x east, z south):
# (label, x, z, street-name regex the snapped node must lie on).
WAYPOINTS: list[tuple[str, float, float, str]] = [
    ("start", 0, 0, r"^Puente Real$"),
    ("sinforiano-mid", 819, 1448, r"Sinforiano Madroñero"),
    ("sinforiano-end", 1229, 1883, r"Sinforiano Madroñero"),
    ("europa", 2139, 868, r"Avenida de Europa"),
    ("san-francisco", 2128, 664, r"Paseo San Francisco"),
    ("obispo-ribera", 2290, 500, r"Obispo San Juan de Ribera"),
    ("plaza-espana", 2346, 438, r"Plaza de España"),
    ("san-juan", 2454, 261, r"^Calle San Juan$"),
    ("plaza-alta", 2549, 138, r"Plaza Alta|Moreno Zancudo"),
    ("plaza-san-jose", 2443, 14, r"Plaza San José"),
    ("joaquin-costa", 1960, 30, r"Avenida Joaquín Costa"),
    # through the archway of Puerta de Palmas: the covered footway under the gate (OSM way 96659409)
    ("puerta-palmas-arch", 1895.2, 180.8, r"way:96659409"),
    ("puerta-palmas-out", 1886.8, 168.7, r"way:96659407"),
    ("puerta-palmas", 1874, 150, r"Puente de Palmas"),
    ("puente-palmas", 1719, -72, r"Puente de Palmas"),
    ("adolfo-diaz-ambrona", 1259, -281, r"Díaz Ambrona"),
    ("avenida-elvas", 259, -112, r"Avenida de Elvas"),
]


def snap(g: nx.DiGraph, osm: OSM, geo: Geo, x: float, z: float, pattern: str) -> int:
    """Nearest graph node to (x, z) on a way whose name matches `pattern`, or on OSM way <id>
    when the pattern is "way:<id>"."""
    way_id = int(pattern[4:]) if pattern.startswith("way:") else None
    rx = re.compile(pattern)
    best, bd = None, math.inf
    for u, v, d in g.edges(data=True):
        if way_id is not None:
            if d["way"] != way_id:
                continue
        elif not rx.search(osm.ways[d["way"]].tags.get("name", "")):
            continue
        for n in (u, v):
            px, pz = geo.node_xz[n]
            dd = (px - x) ** 2 + (pz - z) ** 2
            if dd < bd:
                best, bd = n, dd
    if best is None:
        raise ValueError(f"no node on a street matching {pattern!r}")
    return best


@dataclass
class RawLap:
    nodes: list[int]
    ways: list[int]  # way id of each edge (len = len(nodes) - 1)
    xz: np.ndarray  # node positions
    waypoints: dict[str, int]


def _route(g: nx.DiGraph, stops: list[int], wp_nodes: dict[str, int], geo: Geo) -> RawLap:
    path = route_through(g, stops)
    ways = [g[u][v]["way"] for u, v in zip(path[:-1], path[1:])]
    xz = np.array([geo.node_xz[n] for n in path])
    return RawLap(path, ways, xz, wp_nodes)


def with_traffic_lap(osm: OSM, geo: Geo, avoid: set[int] | None = None, overrides: dict[int, float] | None = None) -> RawLap:
    """The lap as first routed: on the carriageways whose traffic goes the runner's way, every ring
    anticlockwise. It fixes which streets the lap follows; the game runs its mirror (raw_lap)."""
    g = build_graph(osm, geo, avoid, overrides, against=False)
    stops = []
    wp_nodes: dict[str, int] = {}
    for label, x, z, pat in WAYPOINTS:
        n = START_NODE if label == "start" else snap(g, osm, geo, x, z, pat)
        stops.append(n)
        wp_nodes[label] = n
    return _route(g, stops, wp_nodes, geo)


def snap_along(g: nx.DiGraph, osm: OSM, geo: Geo, x: float, z: float, heading: np.ndarray, pattern: str,
               radius: float = 60.0) -> int:
    """Like `snap`, but only nodes the graph can pass through heading the same way as `heading`
    (an in-edge and an out-edge on a matching way, both within 60° of it): on a dual road that is
    a node of the carriageway the runner may use."""
    way_id = int(pattern[4:]) if pattern.startswith("way:") else None
    rx = re.compile(pattern)

    def match(w: int) -> bool:
        return w == way_id if way_id is not None else bool(rx.search(osm.ways[w].tags.get("name", "")))

    def along(u: int, v: int) -> float:
        d = np.asarray(geo.node_xz[v]) - np.asarray(geo.node_xz[u])
        n = float(np.hypot(*d))
        return float(d @ heading) / n if n > 0 else 0.0

    # strict: through the node along the street; then: at least into or out of it along the street
    # (a waypoint at the end of a carriageway)
    for need in (2, 1):
        best, bd = None, math.inf
        for n in g.nodes:
            px, pz = geo.node_xz[n]
            dd = (px - x) ** 2 + (pz - z) ** 2
            if dd > radius ** 2 or dd >= bd:
                continue
            ins = [along(u, n) for u, _, d in g.in_edges(n, data=True) if match(d["way"])]
            outs = [along(n, v) for _, v, d in g.out_edges(n, data=True) if match(d["way"])]
            ok = [bool(ins) and max(ins) > 0.5, bool(outs) and max(outs) > 0.5]
            if sum(ok) >= need:
                best, bd = n, dd
        if best is not None:
            return best
    raise ValueError(f"no node to pass through along {pattern!r} near ({x:.0f}, {z:.0f})")


def raw_lap(osm: OSM, geo: Geo, avoid: set[int] | None = None, overrides: dict[int, float] | None = None) -> RawLap:
    """The game's lap (issue #40): the same streets, in the same order, as the with-traffic lap, but
    on the carriageway whose traffic comes towards the runner and clockwise round every ring. Routed
    on the against-traffic graph inside a corridor round the with-traffic lap, through its waypoints
    snapped to nodes the runner can pass through in its direction."""
    old = with_traffic_lap(osm, geo, avoid, overrides)
    rings_used = {w for w in old.ways if osm.ways[w].tags.get("junction") in ("roundabout", "circular")}
    # every way of those rings (a pass may now go round the other side): flood along shared nodes
    all_rings = [w for w in osm.ways.values() if w.tags.get("junction") in ("roundabout", "circular")]
    ring_ways = set(rings_used)
    ring_nodes = {n for w in rings_used for n in osm.ways[w].nodes}
    grown = True
    while grown:
        grown = False
        for w in all_rings:
            if w.id not in ring_ways and set(w.nodes) & ring_nodes:
                ring_ways.add(w.id)
                ring_nodes.update(w.nodes)
                grown = True
    g = build_graph(osm, geo, avoid, overrides, against=True,
                    corridor=Corridor(LineString(old.xz), ring_ways))
    pos = {n: i for i, n in enumerate(old.nodes)}
    stops = []
    wp_nodes: dict[str, int] = {}
    for label, _, _, pat in WAYPOINTS:
        if label == "start":
            n = ROUTE_START_NODE
        else:
            i = pos[old.waypoints[label]]
            a, b = old.xz[max(i - 1, 0)], old.xz[min(i + 1, len(old.xz) - 1)]
            h = (b - a) / max(float(np.hypot(*(b - a))), 1e-9)
            n = snap_along(g, osm, geo, *old.xz[i], h, pat)
        stops.append(n)
        wp_nodes[label] = n
    return _route(g, stops, wp_nodes, geo)


def resample(xz: np.ndarray, step: float) -> tuple[np.ndarray, np.ndarray]:
    """Resample a closed polyline (last point == first) at ~step metres. Returns points (open, n)
    and the parameter (distance along the input) of each sample."""
    seg = np.hypot(*np.diff(xz, axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    L = s[-1]
    n = max(8, int(round(L / step)))
    t = np.linspace(0, L, n, endpoint=False)
    x = np.interp(t, s, xz[:, 0])
    z = np.interp(t, s, xz[:, 1])
    return np.stack([x, z], 1), t


def curvature_radius(p: np.ndarray) -> np.ndarray:
    """Signed radius at each point of a closed polyline (circumcircle of neighbours, +left turn)."""
    a, b, c = np.roll(p, 1, 0), p, np.roll(p, -1, 0)
    ab, bc, ca = b - a, c - b, a - c
    cross = ab[:, 0] * bc[:, 1] - ab[:, 1] * bc[:, 0]
    la, lb, lc = (np.hypot(*v.T) for v in (ab, bc, ca))
    with np.errstate(divide="ignore", invalid="ignore"):
        r = la * lb * lc / (2 * np.abs(cross))
    r = np.where(np.abs(cross) < 1e-9, np.inf, r)
    return np.sign(cross) * r


def radius_over(p: np.ndarray, span: int) -> np.ndarray:
    """Radius measured over +-span samples (robust to sample noise)."""
    a, b, c = np.roll(p, span, 0), p, np.roll(p, -span, 0)
    ab, bc, ca = b - a, c - b, a - c
    cross = ab[:, 0] * bc[:, 1] - ab[:, 1] * bc[:, 0]
    la, lb, lc = (np.hypot(*v.T) for v in (ab, bc, ca))
    with np.errstate(divide="ignore", invalid="ignore"):
        r = la * lb * lc / (2 * np.abs(cross))
    return np.where(np.abs(cross) < 1e-9, np.inf, r)


def smooth_closed(p: np.ndarray, sigma: np.ndarray | float, iters: int = 1) -> np.ndarray:
    """Gaussian smoothing of a closed polyline with a per-point sigma (in samples)."""
    sig = np.broadcast_to(np.asarray(sigma, float), (len(p),))
    out = p.copy()
    for _ in range(iters):
        levels = np.unique(np.round(sig * 2) / 2)
        res = out.copy()
        for lv in levels:
            if lv <= 0:
                continue
            sm = np.stack([gaussian_filter1d(out[:, k], lv, mode="wrap") for k in (0, 1)], 1)
            m = np.round(sig * 2) / 2 == lv
            res[m] = sm[m]
        out = res
    return out
