"""Render the development floor plans from the same geometry used by the server."""
import json
from pathlib import Path
import sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.patches import Rectangle
from matplotlib.collections import PatchCollection

source = json.loads(Path(sys.argv[1]).read_text())
output = Path(sys.argv[2])
ink = "#ded8cd"
brass = "#d1aa6e"
back = "#131819"
green = "#8bb4a6"
muted = "#aaa99c"
palette = ["#343d40", "#2c4146", "#4d333a", "#473141", "#4d4035", "#39484a", "#3f4540", "#473832", "#383f3b"]

def rect(data):
    return Rectangle((data["x1"], data["z1"]), data["x2"] - data["x1"], data["z2"] - data["z1"])

def marker(ax, p, text, color, shape, size=22, dx=.7, dy=.35):
    ax.scatter(p["x"], p["z"], s=size, c=color, marker=shape, zorder=5)
    if text:
        ax.text(p["x"]+dx, p["z"]+dy, text, color=color, fontsize=7.1, zorder=6)

def draw_floor(floor):
    fig = plt.figure(figsize=(15.5, 12), facecolor=back)
    ax = fig.add_axes([.06, .10, .68, .76], facecolor=back)
    fig.text(.075, .94, "FULL TILT HQ", color=ink, fontsize=30, fontfamily="serif")
    fig.text(.076, .907, "LØCKDØWN  /  DEVELOPMENT V0.3–V0.4", color=brass, fontsize=10)
    fig.text(.75, .927, "L0  /  HEADQUARTERS" if floor == "L0" else "B1  /  THE UNDERBELLY", color=ink, fontsize=15)
    geom = source["floors"][floor]
    ax.add_collection(PatchCollection([rect(a) for a in geom["rectangles"]], facecolor="#303936", edgecolor="none"))
    if floor == "L0":
        for color, area in zip(palette, source["rooms"]):
            room = area["rect"]
            patch = rect(room)
            patch.set(facecolor=color, edgecolor=brass, linewidth=.60)
            ax.add_patch(patch)
            x, z = (room["x1"] + room["x2"]) / 2, (room["z1"] + room["z2"]) / 2
            name = ("High Roller Room" if area["id"] == "high" else area["name"]).upper()
            ax.text(x, z-.25, name, va="center", ha="center", fontsize=9, color=ink, fontweight="bold", zorder=8)
            ax.text(x, z+1.0, f"{patch.get_width():g} × {patch.get_height():g} m", ha="center", fontsize=8, color=muted, zorder=8)
        for p in source["furniture"]:
            ax.add_patch(Rectangle((p["x"]-p["w"]/2,p["z"]-p["d"]/2),p["w"],p["d"],facecolor="#766958",edgecolor="none", alpha=.66))
        for p in source["spawns"]:
            marker(ax,p,"",green,"o",11)
        for p in source["loot"]:
            marker(ax,p,"",muted,".",5)
        for p in source["intelligence"]:
            marker(ax,p,"","#bba0c5","+",19)
        for title,p in source["generators"].items():
            marker(ax,p,title,brass,"s",31)
        for title,p in source["extraction"].items():
            marker(ax,p,f"ESC {title}", "#93d3b0","*",72)
        for key,title in [("terminal","ID"),("recovery","REC"),("panel","CTRL")]:
            marker(ax,source[key],title,"#d1a28a","P",29)
    else:
        for gate in source["gates"]:
            marker(ax,gate,gate["id"],"#d88272","|",145)
        for p in [(20,11),(31,11),(43,11),(20,30),(31,30),(43,30),(20,48),(31,48),(43,48)]:
            ax.scatter(*p,s=17,facecolor=back,edgecolors=brass,zorder=4)
    for w in geom["walls"]:
        if w["axis"] == "x":
            ax.plot([w["from"],w["to"]],[w["at"],w["at"]],c="#80745d",lw=.55)
        else:
            ax.plot([w["at"],w["at"]],[w["from"],w["to"]],c="#80745d",lw=.55)
    for hatch in source["hatches"]:
        marker(ax,hatch,hatch["id"] if floor == "B1" else "",green if hatch.get("egress") else "#85aeb9","v",32)
    if floor == "B1":
        ax.plot([20,20,31],[30,40,40],c=green,alpha=.13,linestyle=":",linewidth=.6)
        ax.plot([20,31,31],[30,30,40],c=green,alpha=.9,linestyle="--",linewidth=1.1)
    ax.set(xlim=(0,65),ylim=(61,0),aspect="equal",xlabel="x position · metres",ylabel="z position · metres")
    ax.set_xticks(range(0,66,5))
    ax.set_yticks(range(0,61,5))
    ax.grid(alpha=.11)
    ax.tick_params(colors=muted,labelsize=8)
    for item in [ax.xaxis.label,ax.yaxis.label]:
        item.set_color(ink)
    for spine in ax.spines.values():
        spine.set_color("#4c5550")
    if floor == "L0":
        lines=[("CIRCUITS",brass),("NW + NE   Control Room / Underbelly",ink),
         ("NW + SW   Afterhours",ink),("NE + SE   Kitchen",ink),("SW + SE   Back Office",ink),
         ("All four   Extraction",ink),("",ink),("PLAN MARKERS",brass),
         ("■  Generator     ★  Escape",ink),("▼  Hatch     ●  Candidate spawn",ink),
         ("·  Potential loot     +  Intelligence search",ink),("ID  Terminal     REC  Recovery",ink),("CTRL  Emergency switch",ink),
         ("",ink),("FOOTPRINT",brass),("65 × 61 m overall",ink),
         (f'{source["floorArea"]["L0"]:,.0f} m² floor union before furniture',ink)]
    else:
        lines=[("NETWORK",brass),("2.42 m maintenance passages",ink),("7 ordinary hatches",ink),
         ("1 emergency evacuation hatch",ink),("5 mechanical gates",ink),("Multiple intersecting loops",ink),
         ("",ink),("ACCESS",brass),("Entry opens with NW + NE",ink),("Contraction disables new entry",ink),
         ("Existing occupants can exit",ink),("Gate controls on both sides",ink),("Dashed line   Sample egress route",green),
         ("",ink),("FOOTPRINT",brass),(f'{source["floorArea"]["B1"]:,.0f} m² floor union',ink)]
    for i,(line,color) in enumerate(lines):
        fig.text(.745, .82-i*.036,line,color=color,fontsize=10)
    fig.text(.08,.045,"Coordinates and interactive placements are generated from the shared collision source.",color=muted,fontsize=9)
    return fig

with PdfPages(output) as pdf:
    for floor in ("L0", "B1"):
        figure = draw_floor(floor)
        pdf.savefig(figure, facecolor=back)
        figure.savefig(output.with_name(output.stem+"-"+floor+".png"), dpi=130, facecolor=back)
        plt.close(figure)
