"""Publish the latest signed-in playback object only on a new Azure checksum."""
from pathlib import Path
import json,base64,hashlib,time
def upload(root,push,save):
    s=Path(__file__).resolve().parents[2]/'hram-azure-p9/state'
    r=root/'state/voice9-uploaded.json'
    x=json.loads((s/'audio.json').read_text())
    old=json.loads(r.read_text()) if r.exists() else {}
    if old.get('sha256')==x['sha256'] and old.get('produced')==x['produced']:
        return x['produced']
    audio=(s/'voice.mp3').read_bytes()
    if not (10000<len(audio)<1350000 and hashlib.sha256(audio).hexdigest()==x['sha256']):raise ValueError('voice size/checksum')
    at=int(x['produced'])
    if not 1700000000000<at<=time.time()*1000+10000:raise ValueError('timestamp')
    push([('CREATE TABLE IF NOT EXISTS voice9(at INTEGER PRIMARY KEY, audio TEXT NOT NULL)',[]),('INSERT INTO voice9(at,audio) VALUES(?,?) ON CONFLICT(at) DO UPDATE SET audio=excluded.audio',[at,base64.b64encode(audio).decode()]),('CREATE TABLE IF NOT EXISTS evening11(at INTEGER PRIMARY KEY)',[]),('DELETE FROM voice9 WHERE at NOT IN (SELECT at FROM evening11) AND at NOT IN (SELECT at FROM voice9 WHERE at NOT IN (SELECT at FROM evening11) ORDER BY at DESC LIMIT 2)',[])])
    save(r,dict(sha256=x['sha256'],produced=at))
    return at
if __name__=='__main__':
    from p6_sync import ROOT,push,save
    print(upload(ROOT,push,save))
