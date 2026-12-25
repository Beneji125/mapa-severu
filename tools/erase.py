# Takes the printed names and markers off a map picture, so the site can draw
# them itself (they stay straight when the map is bent over the big one).
#   for n in $(seq 0 15); do python3 tools/erase.py $n; done; python3 tools/erase.py join
# Needs: pip install opencv-contrib-python-headless. The sixteen parts can run
# side by side. Reads and writes tools/clean/stribrne-pomezi.*
#
# In the .json: "names" [name, kind, height, line through it], "places"
# [name, kind, marker, box round the name], "extra" boxes to clear, and
# "lines": roads (s solid, d dotted) and rivers (r, R wide) that ran under the
# names, drawn again across the gaps.
import cv2, json, os, sys, tempfile
import numpy as np
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MAP = 'stribrne-pomezi'
data = json.load(open(f'{ROOT}/tools/clean/{MAP}.json', encoding='utf-8'))
regions, places, X, lines = data['names'], data['places'], data['extra'], data['lines']
PART = os.path.join(tempfile.gettempdir(), f'erase-{MAP}-%s.npz')
im=cv2.imread(f'{ROOT}/docs/maps/{MAP}.webp');H,W=im.shape[:2]
lab=cv2.cvtColor(im,cv2.COLOR_BGR2LAB)
def shape(kind,x):
    m=np.zeros((H,W),np.uint8)
    if kind=='r': cv2.polylines(m,[np.array(x[3],np.int32)],False,255,x[2]+8)
    elif kind=='p':
        b=x[3];cv2.rectangle(m,(b[0]-2,b[1]-2),(b[2]+2,b[3]+2),255,-1);cv2.circle(m,tuple(x[2]),13 if x[1]=='city' else 9,255,-1)
    else: cv2.rectangle(m,x[:2],x[2:],255,-1)
    return m
hsv=cv2.cvtColor(im,cv2.COLOR_BGR2HSV);pale=((hsv[...,2]>205)&(hsv[...,1]<75)).astype(np.uint8)*255
def tight(m,h):
    # the pale halo, closed over the letters inside it: rivers and roads beside the words survive
    p=cv2.morphologyEx(pale&m,cv2.MORPH_OPEN,np.ones((2,2),np.uint8));k=max(9,int(h*.3))|1
    p=cv2.morphologyEx(p,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(k,k)))
    return cv2.dilate(p,np.ones((5,5),np.uint8))&cv2.dilate(m,np.ones((5,5),np.uint8))
S=[tight(shape('r',r),r[2]) if r[2]>=28 and r[1]!='forest' else shape('r',r) for r in regions]+[shape('p',p) for p in places]+[shape('x',x) for x in X]
allm=np.zeros((H,W),np.uint8)
for q in S: allm|=q
for b in ((1256,828,1512,1080),(1436,400,1512,1080)): cv2.rectangle(allm,b[:2],b[2:],255,-1)
# roads and rivers: never copied into a gap, only mended across it afterwards
hh,ss,vv=cv2.split(hsv)
net=(((hh<8)|(hh>170))&(ss>110)&(vv<190)|((hh>88)&(hh<125)&(ss>35))).astype(np.uint8)*255
net=cv2.morphologyEx(net,cv2.MORPH_OPEN,np.ones((2,2),np.uint8));net=cv2.dilate(net,np.ones((7,7),np.uint8))
src=allm|net
XS=[28,400,770,1130,1436];YS=[30,300,560,800,1050]
if sys.argv[1]!='join':
    i,j=int(sys.argv[1])%4,int(sys.argv[1])//4;pad=50
    x0,y0,x1,y1=max(28,XS[i]-pad),max(30,YS[j]-pad),min(1436,XS[i+1]+pad),min(1050,YS[j+1]+pad)
    cv2.setNumThreads(1);cv2.setRNGSeed(5);o=np.zeros((y1-y0,x1-x0,3),np.uint8)
    cv2.xphoto.inpaint(lab[y0:y1,x0:x1].copy(),255-src[y0:y1,x0:x1],o,cv2.xphoto.INPAINT_SHIFTMAP)
    np.savez(PART % sys.argv[1],o=o,b=[x0,y0,x1,y1])
else:
    o=lab.copy()
    for n in range(16):
        i,j=n%4,n//4;z=np.load(PART % n);x0,y0,x1,y1=z['b'];X0,Y0,X1,Y1=XS[i],YS[j],XS[i+1],YS[j+1]
        o[Y0:Y1,X0:X1]=z['o'][Y0-y0:Y1-y0,X0-x0:X1-x0]
    o=cv2.cvtColor(o,cv2.COLOR_LAB2BGR);o=np.where((allm>0)[...,None],o,im)
    big=cv2.resize(o,None,fx=4,fy=4,interpolation=cv2.INTER_CUBIC)
    def curve(p,step):
        P=[p[0]]+p+[p[-1]];out=[]
        for a,b,c,d in zip(P,P[1:],P[2:],P[3:]):
            a,b,c,d=map(np.array,(a,b,c,d))
            for t in np.linspace(0,1,40,endpoint=False): out.append(.5*((2*b)+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
        out=np.array(out+[p[-1]]);l=np.r_[0,np.cumsum(np.hypot(*np.diff(out,axis=0).T))]
        q=np.arange(0,l[-1],step);return np.c_[np.interp(q,l,out[:,0]),np.interp(q,l,out[:,1])]
    pl=lambda c,col,w:cv2.polylines(big,[np.round(c*4*16).astype(np.int32)],False,col,int(w*4),cv2.LINE_AA,4)
    for k,p in lines:
        if k in 'rR':
            c=curve(p,1);w=7 if k=='R' else 3.4;pl(c,(88,72,58),w);pl(c,(205,190,160) if k=='R' else (150,125,98),w-2.4)
    for k,p in lines:
        if k=='s': c=curve(p,1);pl(c,(190,215,225),3.6);pl(c,(38,36,118),1.9)
        if k=='d':
            for x,y in curve(p,5.2): cv2.circle(big,(int(x*4),int(y*4)),9,(190,215,225),-1,cv2.LINE_AA)
            for x,y in curve(p,5.2): cv2.circle(big,(int(x*4),int(y*4)),6,(38,36,118),-1,cv2.LINE_AA)
    mended=cv2.resize(big,(W,H),interpolation=cv2.INTER_AREA);o=np.where((allm>0)[...,None],mended,o)
    cv2.imwrite(f'{ROOT}/tools/clean/{MAP}.webp', o, [cv2.IMWRITE_WEBP_QUALITY, 88])
