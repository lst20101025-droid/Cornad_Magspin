/* MagSpin: the real CAD head with illustrative, uncalibrated operating motion. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const canvas=$('model-canvas'),port=$('viewport'),stage=$('stage');
  if(!canvas||!port||!stage)return;
  const instrument=port.closest('.in-instrument')||port,motion=matchMedia('(prefers-reduced-motion: reduce)');
  const state={zoom:1,wind:false,speed:50};
  const windToggle=$('wind-toggle'),windSpeed=$('wind-speed'),windSetting=$('wind-setting');
  const operationStatus=$('wind-operation-state');
  const feedback=$('rotor-feedback'),response=$('rotor-response'),direction=$('rotor-direction'),torque=$('rotor-torque');
  const cameraButtons=['left','right','near','far'];
  let engine=null,mode='poster',offlinePromise;
  let frame=0,lastTime=null,dirty=true,inView=false,notice='';
  // Preloading is not visibility. The first offscreen observation must keep this pending.
  let autoWindPending=!document.hidden&&!motion.matches;

  function canRun(){return mode==='webgl'&&Boolean(engine)&&!document.hidden&&!motion.matches&&inView}
  function maybeStartWind(){
    if(document.hidden||motion.matches)autoWindPending=false;
    if(!autoWindPending||!canRun())return;
    autoWindPending=false;state.speed=50;state.wind=true;notice='';updateWindUI();invalidate();
  }
  function updateWindUI(){
    const available=canRun();
    if(windToggle){
      windToggle.disabled=!available;
      windToggle.setAttribute('aria-pressed',String(state.wind));
      windToggle.textContent=state.wind?'Wind On':'Wind Off';
    }
    if(windSpeed){
      windSpeed.disabled=!available;windSpeed.value=String(state.speed);
      windSpeed.setAttribute('aria-valuetext',state.speed===0?'Still air':Math.abs(state.speed)+'% relative wind '+(state.speed>0?'right':'left'));
      windSpeed.style.setProperty('--wind-a',Math.min(50,(state.speed+100)/2)+'%');
      windSpeed.style.setProperty('--wind-b',Math.max(50,(state.speed+100)/2)+'%');
    }
    if(windSetting)windSetting.textContent=state.speed===0?'Still air':(state.speed>0?'Right':'Left')+' · '+(state.speed>0?'+':'−')+Math.abs(state.speed)+'% scale';
    if(feedback)feedback.hidden=mode!=='webgl';
    updateMotionUI(engine?.motionState());
    if(operationStatus){
      let text='Wind is off. Turn it on to run the model.';
      if(mode==='static')text='3D wind requires WebGL. The real CAD preview remains available.';
      else if(mode!=='webgl')text='Wind will be available when the 3D model loads.';
      else if(motion.matches)text='Continuous motion is disabled by your reduced-motion setting.';
      else if(state.wind)text=state.speed===0?'Wind is on · still air.':'Wind is on · flowing '+(state.speed>0?'right':'left')+'.';
      else if(notice)text=notice;
      if(operationStatus.textContent!==text)operationStatus.textContent=text;
    }
  }
  function updateMotionUI(snapshot){
    const put=(element,text)=>{if(element&&element.textContent!==text)element.textContent=text};
    put(response,snapshot?.mode||'Stopped');
    put(direction,snapshot?.direction||'Stopped');
    put(torque,!snapshot||Math.abs(snapshot.torque)<.002?'Balanced':snapshot.torque>0?'Counterclockwise':'Clockwise');
  }
  function schedule(){if(!frame&&!document.hidden)frame=requestAnimationFrame(tick)}
  function invalidate(){dirty=true;schedule()}
  function hardStop(message,restPose=false){
    autoWindPending=false;state.wind=false;notice=message||'';engine?.stop(restPose);updateWindUI();invalidate();
  }
  function tick(now){
    frame=0;
    if(document.hidden){lastTime=null;return}
    const dt=lastTime===null?0:clamp((now-lastTime)/1000,0,.25);lastTime=now;
    const moving=engine?engine.step(dt):false;
    if(engine&&(dirty||moving)){engine.draw();dirty=false}
    if(moving)schedule();else lastTime=null;
  }
  $('reset').onclick=()=>{hardStop('',true);state.zoom=1;engine?.homeAngle();invalidate()};
  windToggle?.addEventListener('click',()=>{
    autoWindPending=false;
    if(!canRun())return;
    state.wind=!state.wind;notice='';updateWindUI();invalidate();
  });
  windSpeed?.addEventListener('input',()=>{
    autoWindPending=false;state.speed=clamp(Number(windSpeed.value)||0,-100,100);notice='';updateWindUI();invalidate();
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      hardStop('Wind stopped while away. Turn it on to continue.');cancelAnimationFrame(frame);frame=0;lastTime=null;
    }else{updateWindUI();invalidate()}
  });
  window.addEventListener('pagehide',()=>hardStop('Wind stopped while away. Turn it on to continue.'));
  motion.addEventListener?.('change',()=>{
    if(motion.matches)hardStop('');
    updateWindUI();invalidate();
  });
  function visibility(visible){
    const wasVisible=inView;inView=visible;
    if(wasVisible&&!inView)hardStop('Wind stopped outside the viewer. Turn it on to continue.');
    else{updateWindUI();maybeStartWind()}
  }
  function checkVisibility(){
    const rect=port.getBoundingClientRect();
    visibility(rect.width>0&&rect.height>0&&rect.bottom>0&&rect.right>0&&rect.top<window.innerHeight&&rect.left<window.innerWidth);
  }
  if('IntersectionObserver' in window){
    new IntersectionObserver(entries=>{
      for(const entry of entries)visibility(entry.isIntersecting&&entry.intersectionRatio>0);
    },{threshold:.01}).observe(port);
  }else{
    checkVisibility();window.addEventListener('scroll',checkVisibility,{passive:true});window.addEventListener('resize',checkVisibility);
  }
  function setMode(next,message){
    mode=next;port.dataset.renderer=next;instrument.dataset.renderer=next;
    $('render-status').textContent=message;
    const live=next==='webgl';cameraButtons.forEach(key=>$(key).disabled=!live);
    canvas.tabIndex=live?0:-1;canvas.setAttribute('aria-hidden',String(!live));
    $('posters').setAttribute('aria-hidden',String(live));
    if(!live)state.wind=false;
    updateWindUI();
  }
  function from64(s){const b=atob(s),v=new Uint8Array(b.length);for(let i=0;i<b.length;i++)v[i]=b.charCodeAt(i);return v.buffer}
  function offline(){
    if(window.__MAGSPIN_HEAD)return Promise.resolve(from64(window.__MAGSPIN_HEAD));
    if(!offlinePromise)offlinePromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='./assets/model/head-offline.js';
      script.onload=()=>{try{resolve(from64(window.__MAGSPIN_HEAD))}catch(e){reject(e)}};
      script.onerror=()=>reject(Error('Local mesh not found'));document.head.append(script);
    });
    return offlinePromise;
  }
  async function meshBytes(){
    if(location.protocol==='file:'||window.__MAGSPIN_HEAD)return offline();
    try{const r=await fetch('./assets/model/magspin-head.glb');if(!r.ok)throw Error(String(r.status));return await r.arrayBuffer()}catch{return offline()}
  }

  async function start(){
    const T=window.MagnusThree;if(!T||!window.MagSpinAirflow||!window.MagSpinDynamics)throw Error('3D engine unavailable');
    const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
    renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.98;
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=1; // Three.js PCF filtering; radius softens the single key-light shadow map.
    renderer.shadowMap.autoUpdate=false;
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.02,80);
    const pmrem=new T.PMREMGenerator(renderer),room=new T.RoomEnvironment(),env=pmrem.fromScene(room,.055);
    scene.environment=env.texture;scene.environmentIntensity=.38;room.dispose();pmrem.dispose();
    scene.add(new T.HemisphereLight(0xf5faf7,0x46534c,.32));
    function light(color,power){const l=new T.DirectionalLight(color,power);scene.add(l,l.target);return l}
    const key=light(0xfff5e9,3.1),fill=light(0xe4eff5,.6),rim=light(0xeaf8f2,1.1);
    key.castShadow=true;key.shadow.intensity=.58;key.shadow.radius=2.6;
    const orbit=new T.OrbitControls(camera,canvas);
    orbit.enableZoom=false;orbit.enablePan=false;orbit.enableDamping=false;
    orbit.rotateSpeed=.72;orbit.minPolarAngle=.08;orbit.maxPolarAngle=Math.PI*.92;
    canvas.style.touchAction='pan-y pinch-zoom';
    let dead=false;
    canvas.addEventListener('webglcontextlost',event=>{
      event.preventDefault();dead=true;hardStop('');engine=null;
      cancelAnimationFrame(frame);frame=0;lastTime=null;setMode('static','Static preview · 3D unavailable');
    });
    const bytes=await meshBytes(),gltf=await new Promise((ok,bad)=>new T.GLTFLoader().parse(bytes,'',ok,bad));
    if(dead){renderer.dispose();return}
    scene.add(gltf.scene);gltf.scene.updateMatrixWorld(true);
    const parts=[];
    gltf.scene.traverse(node=>{
      if(!node.isMesh||!Array.isArray(node.userData.explode))return;
      const box=new T.Box3().setFromObject(node);if(box.isEmpty())return;
      node.castShadow=true;node.receiveShadow=true;
      parts.push({node,box,kind:node.userData.kind,carried:false});
    });
    const byName=new Map(parts.map(part=>[part.node.name,part]));
    const shaft=byName.get('carrier-07-central-shaft');
    const cylinders=parts.filter(part=>/-magnus-cylinder$/.test(part.node.name));
    if(parts.length!==42||!shaft||cylinders.length!==3)throw Error('Unrecognized assembly for operating motion');
    const shaftCenter=shaft.box.getCenter(new T.Vector3());
    const main=new T.Group();main.name='illustrative-main-rotor';main.position.set(shaftCenter.x,0,shaftCenter.z);
    gltf.scene.add(main);main.updateMatrixWorld(true);
    const spins=cylinders.map(part=>{
      const center=part.box.getCenter(new T.Vector3()),pivot=new T.Group();
      pivot.name='illustrative-cylinder-'+part.node.userData.rotorAssembly;
      pivot.position.set(center.x-main.position.x,0,center.z-main.position.z);main.add(pivot);pivot.updateMatrixWorld(true);
      // Surface witness marks make an otherwise symmetric cylinder's own rotation visible.
      // They follow its CAD coordinates; no mesh is added.
      const material=part.node.material.clone();
      material.onBeforeCompile=shader=>{
        shader.uniforms.cylinderCenter={value:new T.Vector3(center.x,0,center.z)};
        shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform vec3 cylinderCenter;\nvarying vec3 cylinderSurface;\nvarying float cylinderSide;');
        shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncylinderSurface = position - cylinderCenter;\ncylinderSide = 1.0 - smoothstep(0.2, 0.65, abs(normal.y));');
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 cylinderSurface;\nvarying float cylinderSide;');
        shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
          vec2 surfaceDirection = normalize(cylinderSurface.xz + vec2(0.000001));
          float lightMark = smoothstep(0.974, 0.993, surfaceDirection.x);
          float darkMark = smoothstep(0.988, 0.998, dot(surfaceDirection, vec2(-0.5885, 0.8085)));
          float fineMark = smoothstep(0.993, 0.999, dot(surfaceDirection, vec2(-0.5885, -0.8085)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.32, darkMark * cylinderSide * 0.75);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.91, 0.86), (lightMark * 0.8 + fineMark * 0.45) * cylinderSide);
        `);
      };
      material.customProgramCacheKey=()=>'magspin-cylinder-witness-marks-v1';
      part.node.material=material;
      return {pivot,center,assembly:part.node.userData.rotorAssembly};
    });
    const mainDrive=new Set(['drive-16-belt-pulley','drive-37-transmission-part','drive-38-belt-pulley','drive-39-belt-pulley']);
    for(const part of parts){
      const node=part.node,assembly=node.userData.rotorAssembly;
      let spin=null;
      if(part.kind==='rotor'||(/-coupling$/.test(node.name)&&assembly>0)){
        spin=spins.find(item=>item.assembly===assembly);
        if(!spin){
          const center=part.box.getCenter(new T.Vector3());
          spin=spins.reduce((best,item)=>Math.hypot(center.x-item.center.x,center.z-item.center.z)<Math.hypot(center.x-best.center.x,center.z-best.center.z)?item:best,spins[0]);
        }
      }
      if(spin){spin.pivot.attach(node);part.carried=true}
      else if(part.kind==='carrier'||assembly>0||mainDrive.has(node.name)){main.attach(node);part.carried=true}
    }
    // The flat CAD export supplies geometry and axes, not a calibrated transmission model.
    // Main-bearing/mount and the offset central drive stay fixed. Carried motors orbit,
    // but their casings do not spin around the cylinder shafts.
    const all=new T.Box3();parts.forEach(part=>all.union(part.box));
    const headCenter=all.getCenter(new T.Vector3()),headSize=all.getSize(new T.Vector3());
    let radius=0;
    for(const part of parts)for(const x of [part.box.min.x,part.box.max.x])for(const z of [part.box.min.z,part.box.max.z])radius=Math.max(radius,Math.hypot(x-shaftCenter.x,z-shaftCenter.z));
    const original=new T.Vector3(.857,.469,.214).normalize(),up=new T.Vector3(0,1,0);
    const windAxis=new T.Vector3().crossVectors(up,original).normalize();
    const lightScale=headSize.length();
    key.position.copy(headCenter).addScaledVector(original,lightScale*2.1).addScaledVector(windAxis,-lightScale*2.4).addScaledVector(up,lightScale*3.4);
    fill.position.copy(headCenter).addScaledVector(original,lightScale*.8).addScaledVector(windAxis,lightScale*3).addScaledVector(up,lightScale*1.2);
    rim.position.copy(headCenter).addScaledVector(original,-lightScale*2.4).addScaledVector(windAxis,lightScale*.9).addScaledVector(up,lightScale*2.4);
    [key,fill,rim].forEach(l=>l.target.position.copy(headCenter));
    const shadowSize=Math.min(renderer.capabilities.maxTextureSize,matchMedia('(max-width: 760px)').matches?1024:2048);
    key.shadow.mapSize.set(shadowSize,shadowSize);key.shadow.bias=-.00012;key.shadow.normalBias=lightScale*.00055;
    const shadowCamera=key.shadow.camera,shadowBounds=new T.Box3(),shadowPoint=new T.Vector3();
    function fitShadow(bounds){
      shadowBounds.copy(bounds);
      shadowBounds.min.x=shaftCenter.x-radius;shadowBounds.max.x=shaftCenter.x+radius;shadowBounds.min.z=shaftCenter.z-radius;shadowBounds.max.z=shaftCenter.z+radius;
      shadowCamera.position.copy(key.position);shadowCamera.lookAt(headCenter);shadowCamera.updateMatrixWorld(true);
      let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity,near=Infinity,far=-Infinity;
      for(const x of [shadowBounds.min.x,shadowBounds.max.x])for(const y of [shadowBounds.min.y,shadowBounds.max.y])for(const z of [shadowBounds.min.z,shadowBounds.max.z]){
        shadowPoint.set(x,y,z).applyMatrix4(shadowCamera.matrixWorldInverse);
        left=Math.min(left,shadowPoint.x);right=Math.max(right,shadowPoint.x);bottom=Math.min(bottom,shadowPoint.y);top=Math.max(top,shadowPoint.y);
        near=Math.min(near,-shadowPoint.z);far=Math.max(far,-shadowPoint.z);
      }
      const pad=lightScale*.045;
      shadowCamera.left=left-pad;shadowCamera.right=right+pad;shadowCamera.bottom=bottom-pad;shadowCamera.top=top+pad;
      shadowCamera.near=Math.max(.01,near-pad);shadowCamera.far=far+pad;shadowCamera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate=true;
    }
    const wind=window.MagSpinAirflow.create(T,scene,{center:headCenter,axis:windAxis,radius,height:headSize.y,count:60});
    const dynamics=window.MagSpinDynamics.create({axis:windAxis,cylinders:spins.map(item=>({x:item.center.x-shaftCenter.x,z:item.center.z-shaftCenter.z}))});
    fitShadow(all);
    const dir=original.clone(),right=new T.Vector3(),vertical=new T.Vector3(),v=new T.Vector3(),center=new T.Vector3(shaftCenter.x,headCenter.y,shaftCenter.z),delta=new T.Vector3();
    let width=0,height=0,resetDirection=true,simulationActive=false;
    function pose(){
      const changed=main.rotation.y!==dynamics.state.phase||spins.some((item,index)=>item.pivot.rotation.y!==dynamics.state.cylinders[index].phase);
      main.rotation.y=dynamics.state.phase;
      spins.forEach((item,index)=>item.pivot.rotation.y=dynamics.state.cylinders[index].phase);
      if(changed)renderer.shadowMap.needsUpdate=true;
    }
    function fit(){
      if(dead)return;
      const w=port.clientWidth,h=port.clientHeight;if(!w||!h)return;
      if(w!==width||h!==height){width=w;height=h;renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.8));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
      if(resetDirection){dir.copy(original);resetDirection=false}else dir.copy(camera.position).sub(orbit.target).normalize();
      right.crossVectors(up,dir).normalize();vertical.crossVectors(dir,right).normalize();
      const slope=Math.tan(camera.fov*Math.PI/360),horizontal=slope*camera.aspect;
      let distance=.15;
      for(const part of parts){
        const b=part.box,steps=part.carried?24:1;
        for(let step=0;step<steps;step++){
          const angle=step/steps*Math.PI*2,c=Math.cos(angle),s=Math.sin(angle);
          for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){
            const px=x-shaftCenter.x,pz=z-shaftCenter.z;
            v.set(shaftCenter.x+px*c+pz*s,y,shaftCenter.z-px*s+pz*c).sub(center);
            distance=Math.max(distance,v.dot(dir)+Math.abs(v.dot(right))/(horizontal*.9),v.dot(dir)+Math.abs(v.dot(vertical))/(slope*.9));
          }
        }
      }
      orbit.target.copy(center);camera.position.copy(center).addScaledVector(dir,distance/state.zoom);orbit.update();
    }
    function stop(reset){
      dynamics.stop(reset);simulationActive=false;wind.clear();pose();updateMotionUI(dynamics.state);
    }
    function step(dt){
      if(dead)return false;
      if(document.hidden||motion.matches||!inView){stop(false);return false}
      const wasMoving=simulationActive;
      simulationActive=dynamics.advance(dt,state.wind,state.speed/100);
      pose();
      const visibleWind=state.wind?state.speed/100:0;
      if(visibleWind)wind.update(dt,visibleWind,camera);else wind.clear();
      updateMotionUI(dynamics.state);
      if(simulationActive||wasMoving)dirty=true;
      return simulationActive;
    }
    orbit.addEventListener('change',invalidate);
    const api={step,stop,motionState(){return dynamics.state},draw(){if(!dead)renderer.render(scene,camera)},homeAngle(){resetDirection=true;fit();invalidate()},
      turn(sign){delta.copy(camera.position).sub(orbit.target).applyAxisAngle(up,sign*Math.PI/9);camera.position.copy(orbit.target).add(delta);orbit.update();fit();invalidate()},
      zoom(factor){state.zoom=clamp(state.zoom*factor,.65,2.35);fit();invalidate()}};
    engine=api;cameraButtons.forEach(key=>$(key).disabled=false);
    $('left').onclick=()=>api.turn(-1);$('right').onclick=()=>api.turn(1);$('near').onclick=()=>api.zoom(1.18);$('far').onclick=()=>api.zoom(1/1.18);
    canvas.onkeydown=event=>{
      if(event.key==='ArrowLeft')api.turn(-1);else if(event.key==='ArrowRight')api.turn(1);
      else if(['+','='].includes(event.key))api.zoom(1.18);else if(event.key==='-')api.zoom(1/1.18);else return;
      event.preventDefault();
    };
    if(window.ResizeObserver)new ResizeObserver(()=>{fit();invalidate()}).observe(port);else window.addEventListener('resize',()=>{fit();invalidate()});
    fit();setMode('webgl','Live 3D · '+parts.length+' parts');maybeStartWind();invalidate();
  }
  updateWindUI();
  let launched=false,observer;
  function launch(){
    if(launched)return;launched=true;observer?.disconnect();$('render-status').textContent='Loading model…';
    start().catch(()=>{hardStop('',true);engine=null;setMode('static','Static preview · CAD render')});
  }
  if('IntersectionObserver' in window){
    observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))launch()},{rootMargin:'480px 0px'});
    observer.observe(port);stage.addEventListener('focusin',launch,{once:true});
  }else launch();
})();
