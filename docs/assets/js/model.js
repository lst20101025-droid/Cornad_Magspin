/* MagSpin: dedicated rotor-head viewer. Only the physically separated head mesh is distributed. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id), clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const smooth=x=>x*x*(3-2*x);
  const canvas=$('model-canvas'),port=$('viewport'),stage=$('stage'),slider=$('spread');
  if(!canvas||!port||!stage||!slider)return;
  const query=new URLSearchParams(location.search), motion=matchMedia('(prefers-reduced-motion: reduce)');
  const val=Number(query.get('spread')),deep=isFinite(val)&&query.has('spread');
  const initial=deep?clamp(val,0,100):0;
  const state={p:initial,zoom:1};
  const viewButtons=['left','right','near','far'],instrument=port.closest('.in-instrument');
  let model=null,offlinePromise,fallbackObjectUrl=null,transition=0;
  function ui() {
    const p=state.p/100, end=p===1;
    $('readout').textContent=String(Math.round(state.p)).padStart(3,'0');
    slider.value=String(Math.round(state.p));slider.style.setProperty('--p',state.p+'%');
    slider.setAttribute('aria-valuetext',Math.round(state.p)+'% exploded');
    $('view-title').textContent=end?'Exploded view':p>0?'Partially exploded':'Assembled view';$('view-en').textContent=end?'EXPLODED HEAD':'ROTOR HEAD';
    $('assembled').setAttribute('aria-pressed',String(p===0));$('exploded').setAttribute('aria-pressed',String(end));
    $('p-head').style.opacity=1-p;$('p-head-end').style.opacity=p;
    $('posters').setAttribute('aria-label','Rotor head close-up, '+Math.round(state.p)+'% exploded');
    updateGesture();
    if(model)model.apply();
  }
  function stopTransition(){cancelAnimationFrame(transition);transition=0}
  function manual(value){stopTransition();state.p=clamp(Number(value)||0,0,100);ui()}
  function moveTo(value){
    stopTransition();const target=clamp(value,0,100),from=state.p;
    if(motion.matches||Math.abs(target-from)<=1){manual(target);return}
    const began=performance.now();
    function step(now){const t=clamp((now-began)/680,0,1);state.p=from+(target-from)*smooth(t);ui();
      if(t<1)transition=requestAnimationFrame(step);else transition=0}
    transition=requestAnimationFrame(step);
  }
  slider.addEventListener('input',()=>manual(slider.value));$('assembled').onclick=()=>moveTo(0);$('exploded').onclick=()=>moveTo(100);
  $('reset').onclick=()=>{state.zoom=1;model?.homeAngle();manual(0)};
  motion.addEventListener?.('change',()=>{if(motion.matches&&transition)manual(Math.round(state.p))});
  function updateGesture(){const s=port.dataset.renderer==='static'?'Use the slider to compare assembly views.':'Drag to rotate. Use the slider to explode.';
    if($('gesture').textContent!==s)$('gesture').textContent=s;}
  function setMode(mode,msg){port.dataset.renderer=mode;instrument.dataset.renderer=mode;$('render-status').textContent=msg;
    const live=mode==='webgl';viewButtons.forEach(key=>$(key).disabled=!live);canvas.tabIndex=live?0:-1;
    canvas.setAttribute('aria-hidden',String(!live));$('posters').setAttribute('aria-hidden',String(live));updateGesture();}
  function from64(s){const b=atob(s),v=new Uint8Array(b.length);for(let i=0;i<b.length;i++)v[i]=b.charCodeAt(i);return v.buffer}
  function offline(){
    if(window.__MAGSPIN_HEAD)return Promise.resolve(from64(window.__MAGSPIN_HEAD));
    if(!offlinePromise)offlinePromise=new Promise((resolve,reject)=>{const s=document.createElement('script');
      s.src='./assets/model/head-offline.js';s.onload=()=>{try{resolve(from64(window.__MAGSPIN_HEAD))}catch(e){reject(e)}};
      s.onerror=()=>reject(new Error('Local mesh not found'));document.head.append(s)});
    return offlinePromise;
  }
  async function meshBytes(){
    if(location.protocol==='file:'||window.__MAGSPIN_HEAD)return offline();
    try{const r=await fetch('./assets/model/magspin-head.glb');if(!r.ok) throw Error(String(r.status));return await r.arrayBuffer()}catch{return offline()}
  }
  // A standalone preview uses an in-memory download; normal sites use a plain relative GLB link.
  if(window.__MAGSPIN_HEAD){const link=$('download-model');link.addEventListener('click',()=>{
    if(!fallbackObjectUrl)fallbackObjectUrl=URL.createObjectURL(new Blob([from64(window.__MAGSPIN_HEAD)],{type:'model/gltf-binary'}));link.href=fallbackObjectUrl;
  })}
  async function start(){
    const T=window.MagnusThree;if(!T)throw Error('3D engine unavailable');
    const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
    renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.02,80);
    const pmrem=new T.PMREMGenerator(renderer),room=new T.RoomEnvironment(),env=pmrem.fromScene(room,.035);
    scene.environment=env.texture;scene.environmentIntensity=.66;room.dispose();pmrem.dispose();
    scene.add(new T.HemisphereLight(0xf2fff8,0x354a3e,.52));
    function light(color,power,pos){const l=new T.DirectionalLight(color,power);l.position.set(...pos);scene.add(l)}
    light(0xf3fbff,2.15,[3,5,3]);light(0xa4ddd8,1.65,[-3,3,-2]);light(0xffe8ce,.55,[-2,1,2]);
    light(0xd9f5e8,.7,[1,4,-4]);
    camera.position.set(1,1.45,2.3);
    const orbit=new T.OrbitControls(camera,canvas);orbit.enableZoom=false;orbit.enablePan=false;orbit.enableDamping=false;
    orbit.rotateSpeed=.72;orbit.minPolarAngle=.08;orbit.maxPolarAngle=Math.PI*.92;
    // Permit the browser's vertical touch scroll; horizontal movement orbits the object.
    canvas.style.touchAction='pan-y pinch-zoom';
    let frame=0,dead=false;
    function render(){if(frame||dead||document.hidden)return;frame=requestAnimationFrame(()=>{frame=0;if(!dead)renderer.render(scene,camera)})}
    orbit.addEventListener('change',render);document.addEventListener('visibilitychange',()=>{if(!document.hidden)render()});
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();dead=true;model=null;setMode('static','Static preview · 3D unavailable')});
    const bytes=await meshBytes(),gltf=await new Promise((ok,bad)=>new T.GLTFLoader().parse(bytes,'',ok,bad));
    if(dead)return;
    scene.add(gltf.scene);gltf.scene.updateMatrixWorld(true);
    const parts=[];
    gltf.scene.traverse(n=>{
      const ex=n.userData.explode;if(!Array.isArray(ex))return;
      const box=new T.Box3().setFromObject(n);if(box.isEmpty())return;
      parts.push({node:n,base:n.position.clone(),d:new T.Vector3(...ex),box,kind:n.userData.kind});
    });
    if(!parts.length)throw Error('Missing assembly nodes');
    const vector=(x,y,z)=>new T.Vector3(x,y,z), original=vector(.857,.469,.214).normalize();
    const dir=original.clone(),up=vector(0,1,0),right=vector(0,0,0),vertical=vector(0,0,0),v=vector(0,0,0);
    const all=new T.Box3(),off=vector(0,0,0),center=vector(0,0,0),delta=vector(0,0,0);
    const shifts={frame:.0,carrier:.11,rotor:.23,drive:.33};
    let w=0,h=0,resetDirection=true;
    function apply(){
      if(dead)return;const nw=port.clientWidth,nh=port.clientHeight;if(!nw||!nh)return;
      if(nw!==w||nh!==h){w=nw;h=nh;renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.8));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
      if(resetDirection){dir.copy(original);resetDirection=false}else{dir.copy(camera.position).sub(orbit.target).normalize()}
      right.crossVectors(up,dir).normalize();vertical.crossVectors(dir,right).normalize();
      all.makeEmpty();const visible=[];
      for(const part of parts){const start=shifts[part.kind]||0;
        const q=smooth(clamp((state.p/100-start)/.66,0,1));off.copy(part.d).multiplyScalar(q);
        part.node.position.copy(part.base).add(off);
        const b=part.currentBox||(part.currentBox=new T.Box3());b.copy(part.box).translate(off);all.union(b);visible.push(b)}
      all.getCenter(center);
      // Project the *individual* part bounds: the empty corners of a single global box would make the wind turbine much too small.
      let distance=.15;const slope=Math.tan(camera.fov*Math.PI/360),horizontal=slope*camera.aspect;
      for(const b of visible)for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){
        v.set(x,y,z).sub(center);const depth=v.dot(dir),dx=Math.abs(v.dot(right)),dy=Math.abs(v.dot(vertical));
        distance=Math.max(distance,depth+dx/(horizontal*.91),depth+dy/(slope*.91))}
      orbit.target.copy(center);camera.position.copy(center).addScaledVector(dir,distance/state.zoom);
      orbit.update();render();
    }
    const api={apply,homeAngle(){resetDirection=true},turn(sign){delta.copy(camera.position).sub(orbit.target).applyAxisAngle(up,sign*Math.PI/9);camera.position.copy(orbit.target).add(delta);orbit.update();apply()},
      zoom(factor){state.zoom=clamp(state.zoom*factor,.65,2.35);apply()}};
    model=api;$('left').onclick=()=>api.turn(-1);$('right').onclick=()=>api.turn(1);$('near').onclick=()=>api.zoom(1.18);$('far').onclick=()=>api.zoom(1/1.18);
    canvas.onkeydown=e=>{if(e.key==='ArrowLeft')api.turn(-1);else if(e.key==='ArrowRight')api.turn(1);else if(['+','='].includes(e.key))api.zoom(1.18);else if(e.key==='-')api.zoom(1/1.18);else return;e.preventDefault()};
    if(window.ResizeObserver)new ResizeObserver(()=>model?.apply()).observe(port);else window.addEventListener('resize',()=>model?.apply());
    apply();renderer.render(scene,camera);setMode('webgl','Live 3D · '+parts.length+' parts');
  }
  ui();
  // Load automatically just before the Model chapter enters view. No click or second document is involved.
  let launched=false,observer;
  function launch(){if(launched)return;launched=true;observer?.disconnect();$('render-status').textContent='Loading model…';
    start().catch(()=>{model=null;setMode('static','Static preview · CAD render')});}
  if('IntersectionObserver' in window){
    observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))launch()},{rootMargin:'480px 0px'});
    observer.observe(port);stage.addEventListener('focusin',launch,{once:true});
  } else launch();
})();
