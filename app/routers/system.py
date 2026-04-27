"""System status endpoint."""
from __future__ import annotations

import shutil
import subprocess

import psutil
from fastapi import APIRouter

from .. import llm

router = APIRouter(prefix="/api", tags=["system"])


def _read_temp() -> float | None:
    try:
        out = subprocess.run(
            ["vcgencmd", "measure_temp"], capture_output=True, text=True, timeout=2
        )
        if out.returncode == 0:
            # format: temp=49.8'C
            line = out.stdout.strip()
            if "=" in line:
                val = line.split("=", 1)[1].split("'")[0]
                return float(val)
    except Exception:
        pass
    # fallback: thermal_zone0
    try:
        with open("/sys/class/thermal/thermal_zone0/temp") as f:
            return float(f.read().strip()) / 1000.0
    except Exception:
        return None


@router.get("/status")
async def status():
    cpu = psutil.cpu_percent(interval=0.2)
    vm = psutil.virtual_memory()
    du = shutil.disk_usage("/")
    temp = _read_temp()
    ok = await llm.ollama_ok()
    return {
        "cpu_percent": cpu,
        "ram": {
            "used_gb": round((vm.total - vm.available) / 1024**3, 2),
            "total_gb": round(vm.total / 1024**3, 2),
            "percent": vm.percent,
        },
        "disk": {
            "used_gb": round(du.used / 1024**3, 2),
            "total_gb": round(du.total / 1024**3, 2),
            "percent": round(du.used / du.total * 100, 1),
        },
        "temp_c": temp,
        "ollama": {"ok": ok, "model": llm.MODEL},
    }
