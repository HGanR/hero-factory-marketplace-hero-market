import * as THREE from 'three';

type Chain=[THREE.Bone,THREE.Bone,THREE.Bone];

export function createWatchRig(
  model:THREE.Object3D,
  root:THREE.Group
){
  const bones:THREE.Bone[]=[];

  model.traverse((object:THREE.Object3D)=>{
    if(object instanceof THREE.Bone){
      bones.push(object as THREE.Bone);
    }
  });

  const name=(bone:THREE.Bone)=>
    bone.name.toLowerCase().replace(/[^a-z0-9]/g,'');

  function find(aliases:string[]){
    for(const alias of aliases){
      const exact=bones.find(b=>name(b)===alias);
      if(exact)return exact;

      const suffix=bones.find(b=>name(b).endsWith(alias));
      if(suffix)return suffix;
    }

    return undefined;
  }

  function ancestor(
    child:THREE.Object3D,
    parent:THREE.Object3D
  ){
    for(let node=child.parent;node;node=node.parent){
      if(node===parent)return true;
    }

    return false;
  }

  function arm(side:'left'|'right'):Chain|undefined{
    const short=side[0];

    const aliases=(items:string[])=>items.flatMap(
      n=>[side+n,short+n,n+side,n+short]
    );

    const upper=find(aliases(['upperarm','arm']));
    const lower=find(aliases(['forearm','lowerarm','elbow']));
    const hand=find(aliases(['hand','wrist']));

    if(!upper||!lower||!hand)return undefined;
    if(upper===lower||lower===hand)return undefined;

    if(!ancestor(lower,upper)||!ancestor(hand,lower)){
      return undefined;
    }

    return [upper,lower,hand];
  }

  const left=arm('left');
  const right=arm('right');
  const head=find(['head']);

  const index=find([
    'righthandindex1','rightindex1','rindex1',
    'index1right','index1r'
  ]);

  const indexTip=find([
    'righthandindex2','rightindex2','rindex2',
    'index2right','index2r'
  ]);

  const fingerSupported=Boolean(
    right&&index&&indexTip&&
    ancestor(index,right[2])&&ancestor(indexTip,index)
  );

  const supported=Boolean(left&&right);

  const watch=new THREE.Group();
  watch.name='TROO smartwatch';
  watch.visible=false;

  const strapMaterial=new THREE.MeshStandardMaterial({
    color:'#15202c',
    roughness:.8,
    metalness:.15
  });

  const caseMaterial=new THREE.MeshStandardMaterial({
    color:'#4b6479',
    roughness:.3,
    metalness:.8
  });

  const screenMaterial=new THREE.MeshBasicMaterial({
    color:'#22d3ee',
    toneMapped:false
  });

  const strap=new THREE.Mesh(
    new THREE.TorusGeometry(.040,.008,8,24),
    strapMaterial
  );

  strap.rotation.x=Math.PI/2;

  const casing=new THREE.Mesh(
    new THREE.BoxGeometry(.084,.067,.022),
    caseMaterial
  );

  casing.position.z=.040;

  const screen=new THREE.Mesh(
    new THREE.PlaneGeometry(.069,.052),
    screenMaterial
  );

  screen.position.z=.052;

  watch.add(strap,casing,screen);
  root.add(watch);

  const world=(object:THREE.Object3D)=>
    object.getWorldPosition(new THREE.Vector3());

  function aim(
    bone:THREE.Bone,
    child:THREE.Bone,
    target:THREE.Vector3
  ){
    const origin=world(bone);
    const from=world(child).sub(origin);
    const to=target.clone().sub(origin);

    if(from.lengthSq()<1e-8||to.lengthSq()<1e-8)return;

    const delta=new THREE.Quaternion().setFromUnitVectors(
      from.normalize(),to.normalize()
    );

    const rotation=bone.getWorldQuaternion(
      new THREE.Quaternion()
    );

    rotation.premultiply(delta);

    const parent=bone.parent?.getWorldQuaternion(
      new THREE.Quaternion()
    )??new THREE.Quaternion();

    bone.quaternion.copy(
      parent.invert().multiply(rotation)
    );

    bone.updateMatrixWorld(true);
  }

  function solve(
    chain:Chain,
    target:THREE.Vector3,
    pole:THREE.Vector3
  ){
    const [a,b,c]=chain;

    const origin=world(a);
    const joint=world(b);
    const end=world(c);

    const l1=origin.distanceTo(joint);
    const l2=joint.distanceTo(end);

    if(Math.min(l1,l2)<.01)return;

    const delta=target.clone().sub(origin);
    const distance=delta.length();

    if(distance<.001)return;

    const direction=delta.normalize();

    const reach=THREE.MathUtils.clamp(
      distance,Math.abs(l1-l2)+.001,l1+l2-.001
    );

    const along=
      (l1*l1-l2*l2+reach*reach)/(2*reach);

    const bend=pole.clone().sub(origin);

    bend.addScaledVector(direction,-bend.dot(direction));

    if(bend.lengthSq()<1e-7)return;

    bend.normalize();

    const elbow=origin.clone()
      .addScaledVector(direction,along)
      .addScaledVector(
        bend,
        Math.sqrt(Math.max(0,l1*l1-along*along))
      );

    aim(a,b,elbow);

    aim(b,c,origin.clone().addScaledVector(direction,reach));
  }

  type Saved={
    bone:THREE.Bone;
    quaternion:THREE.Quaternion;
  };

  let saved:Saved[]=[];

  function restoreGesture(){
    if(!saved.length)return;
    for(const state of saved){
      state.bone.quaternion.copy(state.quaternion);
    }

    saved=[];
    root.updateMatrixWorld(true);
  }

  function updateAccessory(){
    if(!left){
      watch.visible=false;
      return;
    }

    root.updateMatrixWorld(true);

    const wrist=world(left[2]);
    const elbow=world(left[1]);

    const axis=wrist.clone().sub(elbow);

    if(axis.lengthSq()<1e-8){
      watch.visible=false;
      return;
    }

    axis.normalize();

    const rootQ=root.getWorldQuaternion(
      new THREE.Quaternion()
    );

    const normal=new THREE.Vector3(0,1,0)
      .applyQuaternion(rootQ);

    normal.addScaledVector(axis,-normal.dot(axis));

    if(normal.lengthSq()<.01){
      normal.set(0,0,1).applyQuaternion(rootQ);
      normal.addScaledVector(axis,-normal.dot(axis));
    }

    if(normal.lengthSq()<1e-8){
      watch.visible=false;
      return;
    }

    normal.normalize();

    const horizontal=axis.clone().cross(normal).normalize();

    normal.copy(horizontal.clone().cross(axis).normalize());

    const orientation=new THREE.Quaternion()
      .setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(
          horizontal,axis,normal
        )
      );

    watch.position.copy(root.worldToLocal(
      wrist.addScaledVector(axis,-.025)
    ));

    watch.quaternion.copy(
      rootQ.invert().multiply(orientation)
    );

    watch.visible=true;
    watch.updateMatrixWorld(true);
  }

  function gesture(progress:number){
    restoreGesture();

    if(!supported||!left||!right){
      updateAccessory();
      return false;
    }

    if(!Number.isFinite(progress))return false;

    const amount=THREE.MathUtils.clamp(progress,0,1);

    const affected=new Set<THREE.Bone>([
      ...left,...right
    ]);

    if(head)affected.add(head);

    if(fingerSupported&&index)affected.add(index);

    saved=Array.from(affected,bone=>({
      bone,quaternion:bone.quaternion.clone()
    }));

    const blend=(chain:Chain,value:number)=>{
      for(const bone of chain){
        const original=saved.find(s=>s.bone===bone);

        if(original){
          const solved=bone.quaternion.clone();

          bone.quaternion.copy(original.quaternion)
            .slerp(solved,value);
        }
      }

      root.updateMatrixWorld(true);
    };

    const raise=THREE.MathUtils.smoothstep(amount,0,.65);

    const tap=THREE.MathUtils.smoothstep(amount,.35,.95);

    const orientation=root.getWorldQuaternion(
      new THREE.Quaternion()
    );

    const forward=new THREE.Vector3(0,0,1)
      .applyQuaternion(orientation);

    const up=new THREE.Vector3(0,1,0);

    const shoulder=world(left[0]);

    const across=shoulder.clone()
      .sub(world(right[0])).normalize();

    const leftTarget=shoulder.clone()
      .addScaledVector(forward,.25)
      .addScaledVector(across,-.12)
      .addScaledVector(up,-.20);

    const leftPole=shoulder.clone()
      .addScaledVector(across,.20)
      .addScaledVector(up,-.42);

    solve(left,leftTarget,leftPole);
    blend(left,raise);

    updateAccessory();

    const watchFace=screen.getWorldPosition(
      new THREE.Vector3()
    );

    const rightTarget=watchFace.clone()
      .addScaledVector(across,-.07)
      .addScaledVector(up,.045);

    const rightPole=world(right[0])
      .addScaledVector(across,-.20)
      .addScaledVector(up,-.40);

    solve(right,rightTarget,rightPole);
    blend(right,tap);

    if(fingerSupported&&index&&indexTip&&tap>0){
      const original=index.quaternion.clone();
      aim(index,indexTip,watchFace);
      const solved=index.quaternion.clone();
      index.quaternion.copy(original).slerp(solved,tap);
    }

    if(head){
      const axis=new THREE.Vector3(1,0,0)
        .applyQuaternion(orientation);

      const rotation=head.getWorldQuaternion(
        new THREE.Quaternion()
      );

      rotation.premultiply(
        new THREE.Quaternion().setFromAxisAngle(
          axis,.23*raise
        )
      );

      const parent=head.parent?.getWorldQuaternion(
        new THREE.Quaternion()
      )??new THREE.Quaternion();

      head.quaternion.copy(
        parent.invert().multiply(rotation)
      );
    }

    root.updateMatrixWorld(true);
    updateAccessory();

    return true;
  }

  function projectionOrigin(){
    updateAccessory();

    if(watch.visible){
      return screen.getWorldPosition(
        new THREE.Vector3()
      );
    }

    return root.localToWorld(
      new THREE.Vector3(.25,1.2,.20)
    );
  }

  function dispose(){
    restoreGesture();

    strap.geometry.dispose();
    casing.geometry.dispose();
    screen.geometry.dispose();

    strapMaterial.dispose();
    caseMaterial.dispose();
    screenMaterial.dispose();

    watch.removeFromParent();
    watch.clear();
  }

  return {
    supported,
    fingerSupported,
    watch,
    restoreGesture,
    updateAccessory,
    gesture,
    projectionOrigin,
    dispose
  };
}
