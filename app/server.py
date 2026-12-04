"""PoseFusion Studio: web interface (FastAPI backend + React/Three.js frontend).

    python app/server.py            -> http://localhost:8000
"""
import os
import sys
import tempfile
import threading
import webbrowser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import cockpit
import engine

app = FastAPI(title="PoseFusion 3D")
DIST = os.path.join(ROOT, "frontend", "dist")
ALLOWED = {".ply", ".pcd", ".xyz", ".pts", ".obj", ".stl", ".off", ".npy", ".png"}


class SceneParams(BaseModel):
    seed: int = 0
    pose: str = "seated"
    stature: float = 0.0
    build: float = 0.0
    variability: float = 0.08
    occlusion: float = 0.25
    noise: float = 0.01
    outliers: float = 0.03
    azimuth: float = 13.0
    elevation: float = 8.0
    distance: float = 2.3
    use_rgb: bool = True
    method: str = "fusion"


class CabinObject(BaseModel):
    kind: str
    pos: list
    tilt: float = 0.0


class CockpitParams(BaseModel):
    seed: int = 1
    stature: float = 0.0
    build: float = 0.0
    lean: float = 0.0
    seat: float = 0.0
    arm: float = 0.0
    turn: float = 0.0
    camera: float = 0.75
    light: str = "jour"
    objects: list[CabinObject] = []


class MeshIn(BaseModel):
    verts: list


@app.get("/api/meta")
def meta():
    return {"methods": {k: v[0] for k, v in engine.METHODS.items()},
            "regions": list(engine.REGIONS)}


@app.get("/api/faces")
def faces():
    return engine.faces()


@app.post("/api/measures")
def measures(p: SceneParams):
    gt, _ = engine._subject(p.model_dump())
    return engine.body_measures(gt["betas"])


@app.post("/api/simulate")
def simulate(p: SceneParams):
    params = p.model_dump()
    if params["method"] not in engine.METHODS:
        raise HTTPException(400, "Méthode inconnue")
    return JSONResponse(engine.simulate(params))


@app.post("/api/compare")
def compare(p: SceneParams):
    return JSONResponse(engine.simulate(p.model_dump(), methods=list(engine.METHODS)))


@app.get("/api/cockpit/layout")
def cockpit_layout():
    return cockpit.layout()


@app.post("/api/cockpit/preview")
def cockpit_preview(p: CockpitParams):
    return JSONResponse(cockpit.preview(p.model_dump()))


# Analyses run one at a time. While one runs, new clicks queue up behind it: only the
# latest one is computed, the older queued ones are skipped (the page ignores them anyway).
_analyse_lock = threading.Lock()
_analyse_latest = [0]


@app.post("/api/cockpit/analyse")
def cockpit_analyse(p: CockpitParams):
    _analyse_latest[0] += 1
    ticket = _analyse_latest[0]
    with _analyse_lock:
        if ticket != _analyse_latest[0]:
            return JSONResponse({"stale": True}, status_code=409)
        return JSONResponse(cockpit.analyse(p.model_dump()))


@app.post("/api/cockpit/compare")
def cockpit_compare(p: CockpitParams):
    return JSONResponse(cockpit.compare(p.model_dump()))


@app.post("/api/upload")
async def upload(file: UploadFile = File(...), unit: str = Form("auto"), up: str = Form("+y"),
                 yaw: float = Form(0.0), depth_scale: float = Form(0.001),
                 fx: float = Form(0.0), fy: float = Form(0.0), cx: float = Form(0.0),
                 cy: float = Form(0.0), method: str = Form("depth")):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED:
        raise HTTPException(400, f"Format non pris en charge : {ext}")
    if method not in ("depth", "robust", "L2", "icp"):
        raise HTTPException(400, "Sans image RGB, seules les méthodes profondeur sont possibles")
    data = await file.read()
    if len(data) > 200 * 1024 * 1024:
        raise HTTPException(400, "Fichier trop volumineux (200 Mo max)")
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "scan" + ext)
        with open(path, "wb") as f:
            f.write(data)
        try:
            result = engine.reconstruct_upload(path, dict(
                unit=unit, up=up, yaw=yaw, depth_scale=depth_scale,
                fx=fx, fy=fy, cx=cx, cy=cy, method=method))
        except ValueError as e:
            raise HTTPException(422, str(e))
    return JSONResponse(result)


@app.post("/api/export_obj")
def export_obj(mesh: MeshIn):
    return Response(engine.export_obj(mesh.verts), media_type="text/plain",
                    headers={"Content-Disposition": "attachment; filename=posefusion_fit.obj"})


if os.path.isdir(DIST):
    app.mount("/assets", StaticFiles(directory=os.path.join(DIST, "assets")), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        target = os.path.join(DIST, path)
        if path and os.path.isfile(target):
            return FileResponse(target)
        return FileResponse(os.path.join(DIST, "index.html"))


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print("Chargement du modèle SMPL...")
    engine.model()
    if "--no-browser" not in sys.argv:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://localhost:{port}")).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
