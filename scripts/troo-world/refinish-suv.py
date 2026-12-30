#!/usr/bin/env python3
"""Re-skin the supplied, original SUV GLB while retaining its working rig.
Usage: python refinish-suv.py input.glb output-directory
Requires NumPy. Writes detailed + parked GLBs with the same exterior profile.
Coordinates: +Z forward, Y up, positive X driver's side. All units metres.
"""
import argparse, copy, json, math, pathlib, struct
from collections import defaultdict
import numpy as np

PI=math.pi
def readglb(path):
    data=pathlib.Path(path).read_bytes()
    n=struct.unpack_from('<I', data,12)[0]
    return json.loads(data[20:20+n]),data[28+n:]
def writeglb(g,b,path):
    g['buffers']=[{'byteLength':len(b)}]
    j=json.dumps(g,separators=(',',':'),allow_nan=False).encode();j+=b' '*((-len(j))%4)
    b=bytes(b)+b'\0'*((-len(b))%4)
    pathlib.Path(path).write_bytes(struct.pack('<III',0x46546c67,2,12+8+len(j)+8+len(b))+struct.pack('<II',len(j),0x4e4f534a)+j+struct.pack('<II',len(b),0x004e4942)+b)
def interp(points,x):
    # Shape-preserving cubic Hermite; monotone between successive control points.
    xs,ys=zip(*points);k=int(np.clip(np.searchsorted(xs,x)-1,0,len(xs)-2))
    h=xs[k+1]-xs[k];d=(ys[k+1]-ys[k])/h;t=max(0,min(1,(x-xs[k])/h))
    def slope(i):
        if i==0:return (ys[1]-ys[0])/(xs[1]-xs[0])
        if i==len(xs)-1:return (ys[-1]-ys[-2])/(xs[-1]-xs[-2])
        a=(ys[i]-ys[i-1])/(xs[i]-xs[i-1]);b=(ys[i+1]-ys[i])/(xs[i+1]-xs[i])
        return 0 if a*b<=0 else 2*a*b/(a+b)
    return (2*t**3-3*t*t+1)*ys[k]+(t**3-2*t*t+t)*h*slope(k)+(-2*t**3+3*t*t)*ys[k+1]+(t**3-t*t)*h*slope(k+1)
def lerp(a,b,t):return a+(b-a)*t
WIDTH=[(-2.6,.88),(-2.51,.957),(-2.3,1.025),(-1.72,1.045),(-1.1,1.022),(-.3,1.01),(.8,1.013),(1.6,1.049),(2.25,1.026),(2.46,.980),(2.55,.89)]
BELT=[(-2.6,1.23),(-2.48,1.30),(-1.8,1.325),(-.5,1.326),(.95,1.325),(1.5,1.285),(2.05,1.214),(2.55,1.115)]
PROFILE=[(0,-.073),(.18,-.025),(.48,.003),(.72,.006),(.91,-.016),(1,-.066)]
ROOFW=[(-2.24,.706),(-1.75,.754),(-.5,.762),(.1,.748),(.32,.696)]
ROOFY=[(-2.24,1.918),(-1.7,1.955),(-.35,1.968),(.1,1.948),(.32,1.914)]
BASE=.43;R=.548;AXLES=(-1.6,1.6)
def belt(z):return interp(BELT,z)
def roofw(z):return interp(ROOFW,z)
def roofy(z):return interp(ROOFY,z)
def bodyx(z,y):
    return interp(WIDTH,z)+interp(PROFILE,(y-BASE)/(belt(z)-BASE))
def arch(z):
    dy=max([math.sqrt(max(0,R*R-(z-a)**2)) for a in AXLES if abs(z-a)<R] or [0])
    return .48+dy if dy>0 else BASE
def crown(t):return max(0,1-abs(t)**4)
def top(z,t):return belt(z)+.042*crown(t)
def roof(z,t):return roofy(z)+.061*crown(t)
def norm(a):
    return a/max(float(np.linalg.norm(a)),1e-20)

# Generate indexed patches, with outward smooth normals across their entire surface.
# Expected normal controls winding and rules out the inside-out sections in the old shell.
def patch(fn,us,vs,outward,mat):
    coords=np.array([[fn(float(u),float(v)) for v in vs] for u in us], dtype=np.float64)
    nu,nv=coords.shape[:2];n=np.empty_like(coords)
    for i in range(nu):
        for j in range(nv):
            du=coords[min(i+1,nu-1),j]-coords[max(i-1,0),j]
            dv=coords[i,min(j+1,nv-1)]-coords[i,max(j-1,0)]
            n[i,j]=norm(np.cross(du,dv))
    inds=[]
    for i in range(nu-1):
        for j in range(nv-1):
            a=i*nv+j;b=(i+1)*nv+j;c=b+1;d=a+1
            inds.extend([a,b,c,a,c,d])
    verts=coords.reshape(-1,3);normals=n.reshape(-1,3);ind=np.array(inds,dtype=np.uint32).reshape(-1,3)
    if np.mean(normals @ np.array(outward))<0:ind=ind[:,[0,2,1]];normals=-normals
    # Degenerate triangles are not exported. Poles and tiny trim corners are common.
    cross=np.cross(verts[ind[:,1]]-verts[ind[:,0]],verts[ind[:,2]]-verts[ind[:,0]])
    ind=ind[np.linalg.norm(cross,axis=1)>1e-9].reshape(-1)
    return (verts,normals,ind,mat)

def transform_geom(p,translation):
    v,n,i,m=p
    return(v-np.asarray(translation),n,i,m)
def merge_geom(parts):
    verts=[];normals=[];ind=[];offset=0
    for v,n,i,mat in parts:verts.append(v);normals.append(n);ind.append(i+offset);offset+=len(v)
    return np.concatenate(verts),np.concatenate(normals),np.concatenate(ind),parts[0][3]

def side(s,z0,z1,detail):
    ns=max(5,int((z1-z0)*(20 if detail else 10)))
    zs=list(np.linspace(z0,z1,ns+1))
    for a in AXLES:
        for theta in np.linspace(0,PI,33 if detail else 19):
            z=a+R*math.cos(theta)
            if z0<z<z1:zs.append(z)
        for z in (a-R-1e-5,a+R+1e-5):
            if z0<z<z1:zs.append(z)
    zs=sorted(set(zs));vs=np.linspace(0,1,11 if detail else 7)
    def surface(z,t):
        y=lerp(arch(z),belt(z),t)
        return (s*bodyx(z,y),y,z)
    p=[patch(surface,zs,vs,(s,0,0),0)]
    # Dark narrow wheel-arch lip, following same profile rather than an isolated flat ring.
    for a in AXLES:
        zz=[z for z in zs if a-R+1e-6<z<a+R-1e-6]
        if len(zz)>=2:
            def lip(z,t):
                y=arch(z)+.008+.036*t
                return (s*(bodyx(z,y)+.006),y,z)
            p.append(patch(lip,zz,[0,1],(s,0,0),3))
    return p
def fascia(z,detail):
    # Horizontal, broad rear/front faces; their borders match outer body panel.
    sign=1 if z>0 else -1
    def fn(t,v):
        y=lerp(BASE,belt(z),v)
        return(t*bodyx(z,y),y,z+sign*.011*crown(t)*math.sin(PI*v))
    return patch(fn,np.linspace(-1,1,25 if detail else 13),np.linspace(0,1,12 if detail else 7),(0,0,sign),0)
def deck(z0,z1,detail):
    return patch(lambda z,t:(t*bodyx(z,belt(z)),top(z,t),z),np.linspace(z0,z1,24 if detail else 12),np.linspace(-1,1,21 if detail else 13),(0,1,0),0)
def bottom(s,z0,z1,detail):
    ns=max(4,int((z1-z0)*10));zs=np.linspace(z0,z1,ns+1)
    # Inward return closes the underside without filling the wheel opening.
    return patch(lambda z,t:(s*lerp(.68,bodyx(z,arch(z)),t),arch(z)-.009,z),zs,[0,1],(0,-1,0),3)

# Cabin shared edges. Each boundary has (bottom z at belt, top z at roof).
A=(1.05,.32);F=(.92,.22);B1=(-.105,-.105);B2=(-.165,-.165)
C1=(-1.17,-1.17);C2=(-1.29,-1.29);D1=(-2.12,-2.06);D2=(-2.48,-2.24)
def cabinpt(s,left,right,u,v):
    zb=lerp(left[0],right[0],u);zt=lerp(left[1],right[1],u)
    z=lerp(zb,zt,v);x=lerp(bodyx(zb,belt(zb)),roofw(zt),v)+.009*math.sin(PI*v)
    y=lerp(belt(zb),roofy(zt),v)
    return (s*x,y,z)
def window(s,lo,hi,mat,detail,trim=False):
    fn=lambda u,v:cabinpt(s,lo,hi,u,v)
    us=np.linspace(0,1,17 if detail else 9);vs=np.linspace(0,1,9 if detail else 5)
    if not trim:return [patch(fn,us,vs,(s,0,0),mat)]
    def outer(u,v):
        q=list(fn(u,v));q[0]+=s*.006;return q
    p=[patch(fn,us,vs,(s,0,0),8)]
    # Four frame strips surrounding the actual window, each follows the curved glass.
    # Frames are attached to the same hinge as glass for opening doors.
    p.extend([patch(lambda u,v:outer(u,lerp(0,.053,v)),us,[0,1],(s,0,0),1),
              patch(lambda u,v:outer(u,lerp(.947,1,v)),us,[0,1],(s,0,0),1),
              patch(lambda u,v:outer(lerp(0,.025,u),v),[0,1],vs,(s,0,0),1),
              patch(lambda u,v:outer(lerp(.975,1,u),v),[0,1],vs,(s,0,0),1)])
    return p
def windshield(front,detail):
    b=A if front else D2
    def fn(t,v):
        zb,zt=b;w0=bodyx(zb,belt(zb));w1=roofw(zt)
        return (t*lerp(w0,w1,v),lerp(top(zb,t),roof(zt,t),v),lerp(zb,zt,v))
    direction=1 if front else -1
    us=np.linspace(-1,1,25 if detail else 13);vs=np.linspace(0,1,13 if detail else 7)
    def overlay(t,v):
        p=list(fn(t,v));p[2]+=direction*.007;return p
    p=[patch(fn,us,vs,(0,.25,direction),8)]
    p.extend([patch(lambda t,v:overlay(t,.045*v),us,[0,1],(0,0,direction),1),
              patch(lambda t,v:overlay(t,.955+.045*v),us,[0,1],(0,0,direction),1),
              patch(lambda t,v:overlay(-1+.041*(t+1),v),[-1,1],vs,(0,0,direction),1),
              patch(lambda t,v:overlay(.918+.041*(t+1),v),[-1,1],vs,(0,0,direction),1)])
    return p
def exterior(detail):
    # Original GLB's node indices are fixed and intentionally unchanged (animations target them).
    # Body side seams are 8 mm; front and rear clipping are independently shaped, not stretched.
    out={}
    gap=.004
    for node,s,a,b in [(6,1,-.11,.95),(7,1,-1.18,-.11),(8,-1,-.11,.95),(9,-1,-1.18,-.11)]:
        out[node]=side(s,a+gap,b-gap,detail)+[bottom(s,a+gap,b-gap,detail)]
    out[2]=side(1,.95+gap,2.55,detail)+side(-1,.95+gap,2.55,detail)+[fascia(2.55,detail),deck(1.05,2.55,detail),bottom(1,.955,2.55,detail),bottom(-1,.955,2.55,detail)]
    out[3]=side(1,-2.60,-1.18-gap,detail)+side(-1,-2.60,-1.18-gap,detail)+[fascia(-2.60,detail),deck(-2.60,-2.48,detail),bottom(1,-2.60,-1.185,detail),bottom(-1,-2.60,-1.185,detail)]
    out[10]=windshield(True,detail);out[12]=windshield(False,detail)
    out[11]=[patch(lambda z,t:(t*roofw(z),roof(z,t),z),np.linspace(-2.24,.32,34 if detail else 17),np.linspace(-1,1,25 if detail else 13),(0,1,0),1)]
    for s,idx in [(1,[13,14,15,16,17,18,20]),(-1,[24,25,26,27,28,29,31])]:
        d,q,c,wf,wr,a,b=idx
        out[d]=window(s,D2,D1,1,detail)
        out[q]=window(s,D1,C2,8,detail,True)
        out[c]=window(s,C2,C1,1,detail)
        out[wf]=window(s,B1,F,8,detail,True)
        out[wr]=window(s,C1,B2,8,detail,True)
        out[a]=window(s,F,A,1,detail)
        out[b]=window(s,B2,B1,1,detail)
    # Remove previous floating roof rails, irregular hood overlay, spoiler, belt strips and posts.
    for i in [19,21,22,30,32,33,41,58,59,211]:out[i]=[]
    # Both rocker panels replaced with mirrored clean sills.
    for s,i in [(1,23),(-1,34)]:
        out[i]=[patch(lambda z,t:(s*(bodyx(z,.435)+.01),.42+.075*t,z),np.linspace(-1.04,.99,18 if detail else 10),[0,1],(s,0,0),0)]
    # Preserve front trim but add a broad dark rear lower valance.
    out[3].append(patch(lambda t,v:(t*bodyx(-2.6,.48+.13*v),.48+.13*v,-2.614-.007*crown(t)),np.linspace(-1,1,17),[0,1],(0,0,-1),3))
    # A modestly inset cargo floor closes the visible rear space without touching the wheels.
    out[3].append(patch(lambda z,t:(t*.76,.64,z),[-2.42,-1.18],[-1,1],(0,1,0),3))
    return out

DTYPE={5126:'<f4',5123:'<u2',5125:'<u4',5121:'u1'}
SIZES={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def parse_accessor(g,b,i):
    a=g['accessors'][i];view=g['bufferViews'][a['bufferView']];s=SIZES[a['type']]
    arr=np.frombuffer(b,dtype=DTYPE[a['componentType']],count=a['count']*s,offset=view.get('byteOffset',0)+a.get('byteOffset',0))
    return arr.reshape(-1,s).copy() if s>1 else arr.copy()
def original_geom(g,b,n):
    if 'mesh' not in n:return []
    return [(parse_accessor(g,b,p['attributes']['POSITION']).astype(np.float64),parse_accessor(g,b,p['attributes']['NORMAL']).astype(np.float64),parse_accessor(g,b,p['indices']).astype(np.uint32),p['material']) for p in g['meshes'][n['mesh']]['primitives']]
class Builder:
    def __init__(self,header):
        self.g=header;self.g.update(accessors=[],bufferViews=[],meshes=[]);self.b=bytearray()
    def accessor(self,x,kind,component,target=None,bounds=False):
        x=np.asarray(x,dtype=DTYPE[component]);self.b+=b'\0'*((-len(self.b))%4)
        bv={'buffer':0,'byteOffset':len(self.b),'byteLength':x.nbytes}
        if target:bv['target']=target
        vi=len(self.g['bufferViews']);self.g['bufferViews'].append(bv);self.b+=x.tobytes()
        a={'bufferView':vi,'componentType':component,'count':len(x),'type':kind}
        if bounds:a.update(min=np.atleast_1d(x.min(axis=0)).tolist(),max=np.atleast_1d(x.max(axis=0)).tolist())
        ai=len(self.g['accessors']);self.g['accessors'].append(a);return ai
    def mesh(self,parts):
        if not parts:return None
        by=defaultdict(list)
        for p in parts:by[p[3]].append(p)
        prim=[]
        for mat,ps in by.items():
            v,n,i,m=merge_geom(ps)
            prim.append({'attributes':{'POSITION':self.accessor(v,'VEC3',5126,34962,True),'NORMAL':self.accessor(n,'VEC3',5126,34962)},'indices':self.accessor(i,'SCALAR',5123 if len(v)<=65535 else 5125,34963),'material':mat})
        idx=len(self.g['meshes']);self.g['meshes'].append({'primitives':prim});return idx
def worldmat(n):
    t=np.eye(4);t[:3,3]=n.get('translation',[0,0,0])
    x,y,z,w=n.get('rotation',[0,0,0,1])
    r=np.array([[1-2*y*y-2*z*z,2*x*y-2*z*w,2*x*z+2*y*w],
                [2*x*y+2*z*w,1-2*x*x-2*z*z,2*y*z-2*x*w],
                [2*x*z-2*y*w,2*y*z+2*x*w,1-2*x*x-2*y*y]])
    t[:3,:3]=r@np.diag(n.get('scale',[1,1,1]));return t

def bake(parts,m):
    res=[]
    for v,n,i,mat in parts:
        vv=v@m[:3,:3].T+m[:3,3];nn=n@np.linalg.inv(m[:3,:3])
        nn=nn/np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-12)
        res.append((vv,nn,i,mat))
    return res

def generate(source,outdir):
    original,b=readglb(source);nodes=original['nodes']
    assert len(nodes)==214 and nodes[6]['name']=='DoorPanel' and nodes[5]['name']=='DoorPivot_RearL'
    # Recolor matches runtime's Paint / Upper names; restrained materials look better under the same lights.
    materials=copy.deepcopy(original['materials'])
    materials[0]['pbrMetallicRoughness'].update(baseColorFactor=[.125,.205,.217,1],roughnessFactor=.27,metallicFactor=.45)
    materials[1]['pbrMetallicRoughness'].update(baseColorFactor=[.025,.035,.045,1],roughnessFactor=.29,metallicFactor=.4)
    materials[8]['pbrMetallicRoughness'].update(baseColorFactor=[.16,.24,.28,.37],roughnessFactor=.12,metallicFactor=0)
    for mat in materials[:2]:mat['extensions']['KHR_materials_clearcoat'].update(clearcoatFactor=.8,clearcoatRoughnessFactor=.16)
    header={'asset':{'version':'2.0','generator':'TROO-VERSE symmetric SUV refinish'},'extensionsUsed':original['extensionsUsed'],'scene':0,'scenes':[{'nodes':[0]}],'materials':materials}
    # The moving door exterior/window vertices are specified in car space but stored in original hinge-local space.
    parents={c:i for i,n in enumerate(nodes) for c in n.get('children',[])}
    transforms={}
    def getworld(i):
        if i not in transforms:transforms[i]=(getworld(parents[i]) if i in parents else np.eye(4))@worldmat(nodes[i])
        return transforms[i]
    def geom_for(i,shell):
        if i in shell:
            return [transform_geom(p,getworld(i)[:3,3]) for p in shell[i]]
        return original_geom(original,b,nodes[i])
    for detail in [True,False]:
        shell=exterior(detail);builder=Builder(copy.deepcopy(header))
        if detail:
            new=copy.deepcopy(nodes);builder.g['nodes']=new
            # Keep shared wheel meshes shared instead of serializing them once per bolt.
            mesh_cache={}
            for i,n in enumerate(new):
                key=('shell',i) if i in shell else ('original',nodes[i].get('mesh'))
                if key not in mesh_cache:mesh_cache[key]=builder.mesh(geom_for(i,shell))
                m=mesh_cache[key]
                if m is None:n.pop('mesh',None)
                else:n['mesh']=m
            # Preserve the original exact clips and named pivot targets.
            builder.g['animations']=copy.deepcopy(original['animations'])
            anim_cache={}
            for a in builder.g['animations']:
                for s in a['samplers']:
                    for prop in ['input','output']:
                        old=s[prop];meta=original['accessors'][old]
                        if old not in anim_cache:anim_cache[old]=builder.accessor(parse_accessor(original,b,old),meta['type'],meta['componentType'],bounds=(prop=='input'))
                        s[prop]=anim_cache[old]
        else:
            # Parked model uses the identical smooth shell stations; no general-purpose
            # decimator touches paint or glass. Bake the current closed rig by material.
            parts=[]
            for i,n in enumerate(nodes):
                if n['name'] in ('Axle','Differential','ChassisRail','DriveShaft','Column','Vent','ConsoleTrim','WheelSpoke','WheelT'):continue
                if n['name'].startswith(('Tooth_','CapT')):continue
                parts.extend(bake(geom_for(i,shell),getworld(i)))
            builder.g['nodes']=[{'name':'Symmetric Luxury SUV parked','mesh':builder.mesh(parts)}]
        # Preserve world lighting markers, local dimensions and exact original door/wheel pivots.
        filename='luxury-suv-v2.glb' if detail else 'luxury-suv-parked-v2.glb'
        tri=sum(builder.g['accessors'][p['indices']]['count']//3 for n in builder.g['nodes'] if 'mesh'in n for p in builder.g['meshes'][n['mesh']]['primitives'])
        draws=sum(len(builder.g['meshes'][n['mesh']]['primitives']) for n in builder.g['nodes'] if 'mesh'in n)
        writeglb(builder.g,builder.b,pathlib.Path(outdir)/filename)
        print(filename,tri,'triangles',draws,'draws',len(builder.b),'binary bytes')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source');p.add_argument('outdir');a=p.parse_args();generate(a.source,a.outdir)
