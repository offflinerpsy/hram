import sys,json,tempfile,sqlite3,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from p5_cycle import pending
class Pending(unittest.TestCase):
    def test_queue(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            c=sqlite3.connect(p/'p5-lab.db')
            c.execute("create table picks(id,topic,text,score,arm,source,at)")
            for i in range(3):
                c.execute("insert into picks values(?, 'reserve', ?, .8, 'cloud','cloud',?)",("p5-"+str(i),'Я спокойно пополняю резерв и чувствую опору в каждом дне',i+1))
            c.commit();c.close()
            def pick(n=90000):
                a={'picks':[dict(id='local',topic='reserve'),dict(id='other',topic='windfall')]}
                b=pending(p,n,a)
                self.assertEqual(a['picks'][1]['id'],'other')
                return a['picks'][0]['id'],b['queued']
            self.assertEqual(pick(),('p5-0',3))
            def record(i,ok,key):
                with (p/'p4-events.jsonl').open('a') as f:f.write(json.dumps(dict(id='p5-'+str(i),key=key,ok=ok))+'\n')
            record(0,True,1);self.assertEqual(pick(),('p5-1',2))
            record(1,False,2);record(1,False,2);self.assertEqual(pick(),('p5-1',2))
            record(1,False,3);self.assertEqual(pick(),('p5-2',1))
            self.assertEqual(pick(5400004),('local',0))
            record(2,True,4);self.assertEqual(pick(),('local',0))
if __name__=='__main__':unittest.main()
