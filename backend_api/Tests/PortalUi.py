"""Run from backend_api with a path to playwright-core and before/after."""
import os, socket, subprocess, sys, tempfile, time
from pathlib import Path
import httpx

with tempfile.TemporaryDirectory() as tmp:
    app = Path(tmp)/'app'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        url = f'http://127.0.0.1:{sock.getsockname()[1]}'
    subprocess.run(['dotnet','publish','backend_api.csproj','--no-restore','-c','Release','-o',str(app),'-v:q'],check=True)
    env=dict(os.environ,ASPNETCORE_URLS=url,ASPNETCORE_ENVIRONMENT='Development',DOTNET_ENVIRONMENT='Development',
             Database__Path=str(Path(tmp)/'test.db'),ICTU_HTTP_SMOKE='1',LOCALAPPDATA=tmp,
             AiService__PrimaryUrl='http://127.0.0.1:1',AiService__LocalFallbackUrl='http://127.0.0.1:1')
    if sys.argv[2]=='academic-production':
        env.update(ASPNETCORE_ENVIRONMENT='Production',DOTNET_ENVIRONMENT='Production')
        env.pop('ICTU_HTTP_SMOKE')
    server=subprocess.Popen(['dotnet','backend_api.dll'],cwd=app,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=env)
    try:
        for _ in range(80):
            try:
                if httpx.get(url,trust_env=False).is_success: break
            except httpx.TransportError: pass
            time.sleep(.2)
        else: raise RuntimeError('localhost unavailable')
        script = 'LecturerUi.cjs' if sys.argv[2].startswith('lecturer-') else 'PortalUi.cjs'
        if sys.argv[2]=='room-dialog': script='RoomDialog.cjs'
        if sys.argv[2]=='p1a': script='P1A.cjs'
        if sys.argv[2]=='p1b': script='P1B.cjs'
        if sys.argv[2]=='v51g3': script='V51Group3.cjs'
        if sys.argv[2]=='v51g2': script='V51Group2.cjs'
        if sys.argv[2]=='v51g1': script='V51Group1.cjs'
        if sys.argv[2]=='v5final': script='V5Final.cjs'
        if sys.argv[2]=='v5admin': script='V5Admin.cjs'
        if sys.argv[2]=='v5settings': script='V5Settings.cjs'
        if sys.argv[2]=='v5reports': script='V5Reports.cjs'
        if sys.argv[2]=='v5monitor': script='V5Monitor.cjs'
        if sys.argv[2]=='v5exams': script='V5Exams.cjs'
        if sys.argv[2]=='p2a': script='P2A.cjs'
        if sys.argv[2]=='v5bank': script='V5Bank.cjs'
        if sys.argv[2]=='p2b': script='P2B.cjs'
        if sys.argv[2]=='d2progress': script='D2Progress.cjs'
        if sys.argv[2]=='v5progress': script='V5Progress.cjs'
        if sys.argv[2]=='v5studio': script='V5Studio.cjs'
        if sys.argv[2]=='v5materials': script='V5Materials.cjs'
        if sys.argv[2].startswith('academic'): script='Academic.cjs'
        subprocess.run(['node','Tests/'+script,sys.argv[1],url,sys.argv[2],tmp],check=True)
    finally:
        server.terminate()
        server.wait(timeout=10)
