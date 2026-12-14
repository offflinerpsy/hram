def exact(cost):
 # Held-Karp. State (mask,last) is the minimum over every starting position.
 from array import array
 n=len(cost)
 assert 1<=n<=16 and all(len(r)==n for r in cost)
 size=1<<n
 dist=array('i',[2147483647])*(size*n)
 prev=bytearray([255])*(size*n)
 for mask in range(1,size):
  remaining=mask
  while remaining:
   bit=remaining&-remaining;remaining-=bit
   last=bit.bit_length()-1;sub=mask^bit;key=n*mask+last
   if not sub:dist[key]=0;continue
   q=sub;base=n*sub;best=2147483647
   while q:
    edge=q&-q;q-=edge;other=edge.bit_length()-1
    d=dist[base+other]+cost[other][last]
    if d<best:best=d;arg=other
   dist[key]=best;prev[key]=arg
 mask=size-1
 last=min(range(n),key=lambda x:dist[n*mask+x])
 path=[]
 while mask:
  path.append(last);back=prev[n*mask+last];mask^=1<<last;last=back
 return path[::-1]
