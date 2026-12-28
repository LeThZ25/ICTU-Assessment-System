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
        if sys.argv[2].startswith('academic'): script='Academic.cjs'
        subprocess.run(['node','Tests/'+script,sys.argv[1],url,sys.argv[2],tmp],check=True)
    finally:
        server.terminate()
        server.wait(timeout=10)
