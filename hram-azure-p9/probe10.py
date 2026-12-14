import urllib.parse as parse,urllib.request as req,json,concurrent.futures,time
tests=['https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+parse.urlencode({'query':'SRC:MED AND TITLE:"self-affirmation"','format':'json','pageSize':2}), 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?'+parse.urlencode(dict(db='pubmed',term='"self-affirmation"[Title]',retmode='json',retmax=3)),'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=16719566,19493324&retmode=json']
def go(u):
 t=time.time()
 try:
  a=json.load(req.urlopen(u,timeout=22));print(u[:39],round(time.time()-t,2),str(a)[:180])
 except Exception as e:print(type(e).__name__,str(e)[:76])
with concurrent.futures.ThreadPoolExecutor(2) as pool:list(pool.map(go,tests))
