# Tegner billederne til SUCCESS MARKETING: python scene.py <ud.png> <samples> <hero|small|mega|vaekst>. Kræver "pip install bpy".
import bpy, math, sys
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; sc.render.engine="CYCLES"; c=sc.cycles; c.samples=int(sys.argv[2]) if len(sys.argv)>2 else 96; c.use_denoising=True; c.device="CPU"
sc.view_settings.view_transform="Standard"; sc.view_settings.exposure=-.35
def mat(n,col,met=0,r=.5,**k):
    m=bpy.data.materials.new(n); m.use_nodes=True; b=m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value=(*col,1); b.inputs["Metallic"].default_value=met; b.inputs["Roughness"].default_value=r
    for a,v in k.items(): b.inputs[a.replace("_"," ")].default_value=v
    return m
def area(loc,to,sx,sy,p,col=(1,1,1)):
    l=bpy.data.lights.new("a","AREA"); l.shape="RECTANGLE"; l.size=sx; l.size_y=sy; l.energy=p; l.color=col; o=bpy.data.objects.new("a",l); o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat("-Z","Y").to_euler(); sc.collection.objects.link(o); return o
def world(k=1):
    w=bpy.data.worlds.new("w"); sc.world=w; w.use_nodes=True; n=w.node_tree.nodes; l=w.node_tree.links; b=n.get("Background")
    g=n.new("ShaderNodeTexCoord"); x=n.new("ShaderNodeSeparateXYZ"); r=n.new("ShaderNodeValToRGB"); m=n.new("ShaderNodeMapRange"); m.inputs[1].default_value=-1; m.inputs[2].default_value=1
    l.new(g.outputs["Generated"],x.inputs[0]); l.new(x.outputs[2],m.inputs[0]); l.new(m.outputs[0],r.inputs[0]); l.new(r.outputs[0],b.inputs[0]); b.inputs[1].default_value=k
    e=r.color_ramp.elements; e[0].position=.0; e[0].color=(.05,.025,.008,1); e[1].position=1; e[1].color=(1,.93,.8,1)
    for p,c in((.38,(.10,.05,.015,1)),(.52,(.36,.25,.12,1)),(.7,(.75,.62,.42,1))): q=e.new(p); q.color=c
out=sys.argv[1]; mode=sys.argv[3] if len(sys.argv)>3 else "hero"
gold=mat("gold",(1.0,.70,.20),1,.13); satin=mat("satin",(1.0,.66,.18),1,.3); black=mat("black",(.012,.011,.01),0,.22,Coat_Weight=1.0,Coat_Roughness=.05)
def add(o,m,smooth=True):
    if o.name not in sc.collection.objects: sc.collection.objects.link(o)
    o.data.materials.clear(); o.data.materials.append(m)
    if smooth and o.type=="MESH": o.data.shade_smooth()
    return o
def bevel(o,w,s=6):
    m=o.modifiers.new("b","BEVEL"); m.width=w; m.segments=s; m.limit_method="ANGLE"; return o
def lathe(prof,mt,n=160):
    vs=[];fs=[];k=len(prof)
    for i in range(n):
        a=2*math.pi*i/n
        for x,r in prof: vs.append((x,r*math.cos(a),r*math.sin(a)))
    for i in range(n):
        for j in range(k-1): fs.append((i*k+j,((i+1)%n)*k+j,((i+1)%n)*k+j+1,i*k+j+1))
    me=bpy.data.meshes.new("l"); me.from_pydata(vs,[],fs); return add(bpy.data.objects.new("l",me),mt)
def S(R,loc=(0,0,0),rot=0,k=1,m=gold):
    A=math.pi*1.36; cu=bpy.data.curves.new("S","CURVE"); cu.dimensions="3D"; sp=cu.splines.new("NURBS"); pts=[]; N=60
    for i in range(N+1):
        t=i/N; L=t<.5; u=(1-2*t) if L else 2*t-1; a=u*A
        pts.append((-math.sin(a),1-math.cos(a)) if L else (math.sin(a),-(1-math.cos(a))))
    sp.points.add(N)
    for p,(x,y) in zip(sp.points,pts): p.co=(x,0,y,1)
    sp.use_endpoint_u=True; sp.order_u=4; cu.bevel_depth=R; cu.bevel_resolution=24; cu.resolution_u=8; o=bpy.data.objects.new("S",cu); sc.collection.objects.link(o); o.data.materials.append(m)
    for x,y in (pts[0],pts[-1]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=96,ring_count=64,radius=R,location=(x,0,y)); b=bpy.context.object; b.data.shade_smooth(); b.data.materials.append(m); b.parent=o
    o.location=loc; o.rotation_euler=(0,0,math.radians(rot)); o.scale=(k,k,k); return o
def cam(loc,to,lens,rx,ry):
    c=bpy.data.cameras.new("c"); c.lens=lens; c.sensor_fit="VERTICAL"; c.sensor_height=36; o=bpy.data.objects.new("c",c); o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat("-Z","Y").to_euler(); sc.collection.objects.link(o); sc.camera=o; sc.render.resolution_x=rx; sc.render.resolution_y=ry
def studio(p=1):
    world(.8); area((-5,-5,4),(0,0,0),2.2,6,900*p); area((5,-4,2),(0,0,0),1,6,330*p,(1,.88,.68)); area((0,-1,7),(0,0,0),7,1.6,600*p); area((2,5,4),(0,0,0),5,3,600*p,(1,.9,.7))
sc.render.film_transparent=True
if mode in("hero","small"):
    S(.40 if mode=="hero" else .5,rot=-22 if mode=="hero" else 0); studio(); cam((0,-12.2,0),(0,0,0),82,1000,1500)
if mode=="mega":
    G=bpy.data.objects.new("G",None); sc.collection.objects.link(G); P=[]
    bell=[(-1.5,.30),(-1.0,.33),(-.4,.42),(.2,.56),(.8,.78),(1.25,1.04),(1.5,1.30),(1.56,1.42)]
    outer=lathe(bell+[(1.60,1.45),(1.60,1.41)]+[(x,r-.05) for x,r in reversed(bell)],gold); P.append(outer)
    for x,r,t in((1.58,1.43,.055),(-.98,.35,.05)): 
        bpy.ops.mesh.primitive_torus_add(major_radius=r,minor_radius=t,major_segments=160,minor_segments=32,location=(x,0,0),rotation=(0,math.pi/2,0)); P.append(add(bpy.context.object,gold))
    P.append(lathe([(-2.05,0),(-2.05,.30),(-2.0,.36),(-1.5,.38),(-1.42,.33),(-1.42,.0)],black)); P.append(lathe([(.1,0),(.1,.12),(.55,.2),(.7,.12),(.72,0)],black))
    bpy.ops.mesh.primitive_cube_add(size=1,location=(-1.15,0,-.95)); h=bpy.context.object; h.scale=(.36,.30,1.25); bpy.ops.object.transform_apply(location=False,scale=True); h.rotation_euler=(0,.2,0); bevel(h,.13); P.append(add(h,black))
    bpy.ops.mesh.primitive_cube_add(size=1,location=(-.88,0,-.62)); h=bpy.context.object; h.scale=(.12,.15,.36); bpy.ops.object.transform_apply(location=False,scale=True); bevel(h,.05); P.append(add(h,gold))
    for o in P: o.parent=G
    G.rotation_euler=(math.radians(8),math.radians(-24),math.radians(-34)); studio(); cam((0,-12,.2),(0,0,-.12),82,1400,1200)
if mode=="vaekst":
    sc.render.film_transparent=False
    bpy.ops.mesh.primitive_plane_add(size=80); add(bpy.context.object,mat("gulv",(.006,.0055,.005),0,.16),False)
    for i in range(6):
        h=.55+i*.34+i*i*.085; bpy.ops.mesh.primitive_cube_add(size=1,location=(-2.6+i*1.04,0,h/2)); o=bpy.context.object; o.scale=(.74,.74,h); bpy.ops.object.transform_apply(location=False,scale=True); bevel(o,.07,8); add(o,gold if i==5 else satin,False)
        for p in o.data.polygons: p.use_smooth=True
    top=.55+5*.34+25*.085; S(.5,(2.6,0,top+.86),-10,.33)
    world(.03); area((-9,-3,7.5),(0,0,1.5),3,5,1500); area((0,1,9),(0,0,0),8,2,500); area((6,-3,3),(0,0,1.5),1,6,350,(1,.85,.6)); area((0,6,3),(0,0,1.5),8,2,260,(1,.8,.5)); area((-1.5,-5,6.5),(2.6,0,5),2.6,2.6,520); area((5.5,-3,6.5),(2.6,0,5),1,3,260,(1,.88,.68)); cam((-4.8,-11.5,2.9),(.05,0,2.3),53,1500,1500)
sc.render.image_settings.color_mode="RGBA"; sc.render.filepath=out; bpy.ops.render.render(write_still=True)
