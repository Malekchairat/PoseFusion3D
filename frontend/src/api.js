async function handle(res) {
  if (!res.ok) {
    let msg = `Erreur ${res.status}`;
    try {
      const body = await res.json();
      if (body.detail) msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return res;
}

const post = (url, body) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(handle).then((r) => r.json());

export const api = {
  cockpitLayout: () => fetch("/api/cockpit/layout").then(handle).then((r) => r.json()),
  cockpitPreview: (p) => post("/api/cockpit/preview", p),
  cockpitAnalyse: (p) => post("/api/cockpit/analyse", p),
  cockpitCompare: (p) => post("/api/cockpit/compare", p),
  faces: () => fetch("/api/faces").then(handle).then((r) => r.json()),
  measures: (p) => post("/api/measures", p),
  simulate: (p) => post("/api/simulate", p),
  compare: (p) => post("/api/compare", p),
  upload: (form) => fetch("/api/upload", { method: "POST", body: form }).then(handle).then((r) => r.json()),
  exportObj: (verts) =>
    fetch("/api/export_obj", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verts }) })
      .then(handle).then((r) => r.blob()),
};
