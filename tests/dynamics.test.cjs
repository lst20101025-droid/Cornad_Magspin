'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,computeForces}=require('../docs/assets/js/dynamics.js');
const axis={x:1,z:0};
const arms=[{x:1,z:0},{x:-.5,z:Math.sqrt(3)/2},{x:-.5,z:-Math.sqrt(3)/2}];
const close=(a,b,tolerance=1e-9)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} differs from ${b}`);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function run(model,seconds,enabled=true,speed=.5,fps=60){
  const count=Math.round(seconds*fps);
  for(let i=0;i<count;i++)model.advance(1/fps,enabled,speed);
  return model.state;
}
function model(parameters){return create({axis,cylinders:arms,parameters})}
function snapshot(m){return [m.state.phase,m.state.omega,m.state.wind,...m.state.cylinders.flatMap(c=>[c.phase,c.spin])];}

test('Magnus force uses the right-handed spin convention and is perpendicular to relative airflow',()=>{
  const result=computeForces({axis,cylinders:[{x:1,z:0}],wind:1,spins:[1],parameters:{kD:0}});
  assert.ok(result.cylinders[0].liftZ>0);
  assert.ok(result.torque<0);
  for(const phase of [0,.4,1.8,-2.4]){
    const forces=computeForces({axis:{x:.6,z:.8},cylinders:arms,phase,wind:.7,omega:.25,spins:[2,-3,1]});
    for(const c of forces.cylinders)close(c.liftX*c.relativeX+c.liftZ*c.relativeZ,0);
  }
});

test('Reversing wind at the same stationary pose and motor state reverses forces and torque',()=>{
  for(const phase of [0,.3,1.4,2.6,-2.3]){
    const inputs={axis,cylinders:arms,phase,omega:0,spins:[2,-1,-2]};
    const forward=computeForces({...inputs,wind:.75});
    const backward=computeForces({...inputs,wind:-.75});
    close(forward.torque,-backward.torque);
    for(let i=0;i<3;i++){
      close(forward.cylinders[i].liftX,-backward.cylinders[i].liftX);
      close(forward.cylinders[i].liftZ,-backward.cylinders[i].liftZ);
      close(forward.cylinders[i].dragX,-backward.cylinders[i].dragX);
      close(forward.cylinders[i].dragZ,-backward.cylinders[i].dragZ);
    }
  }
});

test('Equal same-spin symmetric cylinders cannot create net uniform-wind driving torque',()=>{
  for(const phase of [0,.7,2.2,-1.4]){
    const forces=computeForces({axis,cylinders:arms,phase,omega:0,wind:.8,spins:[3,3,3]});
    close(forces.torque,0);
  }
});

test('The assumed differential controller gives starting torque in either wind direction without dead angles',()=>{
  for(let i=0;i<48;i++){
    const phase=i*Math.PI/24;
    const spins=arms.map(arm=>-6*.7*(arm.x*Math.cos(phase)+arm.z*Math.sin(phase)));
    const forward=computeForces({axis,cylinders:arms,phase,wind:.7,spins});
    const backward=computeForces({axis,cylinders:arms,phase,wind:-.7,spins});
    assert.ok(forward.torque>0);
    assert.ok(backward.torque<0);
  }
});

test('Net air torque is the sum of individual moments; load and inertia affect angular acceleration',()=>{
  const input={axis,cylinders:arms,phase:.8,wind:.65,omega:.3,spins:[2,-2,1]};
  const a=computeForces({...input,parameters:{inertia:2}});
  const b=computeForces({...input,parameters:{inertia:4}});
  close(a.torque,a.cylinders.reduce((sum,c)=>sum+c.torque,0));
  for(const c of a.cylinders)close(c.torque,c.z*(c.liftX+c.dragX)-c.x*(c.liftZ+c.dragZ));
  close(a.acceleration,b.acceleration*2);
  assert.ok(a.netTorque<a.torque);
});

test('Positive and negative wind can start the rotor from zero independently of carrier rotation',()=>{
  for(const speed of [.5,-.5]){
    const m=model();run(m,10,true,speed);
    assert.ok(m.state.omega*speed>0);
    assert.ok(m.state.cylinders.some(c=>Math.abs(c.spin)>.1));
    assert.ok(new Set(m.state.cylinders.map(c=>c.spin.toFixed(3))).size>1);
    assert.equal(m.state.direction,speed>0?'Counterclockwise':'Clockwise');
  }
});

test('Live reversal changes torque before velocity reverses, preserving inertial continuity',()=>{
  const m=model();run(m,10);
  const before=snapshot(m),omega=m.state.omega;
  m.advance(0,true,-.5);
  assert.deepEqual(snapshot(m),before);
  run(m,1,true,-.5);
  assert.ok(m.state.omega>0&&m.state.omega<omega);
  assert.ok(m.state.torque<0&&m.state.acceleration<0);
  assert.equal(m.state.mode,'Braking');
  run(m,10,true,-.5);
  assert.ok(m.state.omega<0);
  assert.equal(m.state.direction,'Clockwise');
});

test('Fixed elapsed time is equivalent across low and high display frame rates',()=>{
  const states=[];
  for(const fps of [15,30,60,144]){
    const m=model();run(m,4,true,.7,fps);run(m,3,true,-.45,fps);run(m,2,false,0,fps);
    states.push(snapshot(m));
  }
  for(const state of states.slice(1))for(let i=0;i<state.length;i++)close(state[i],states[0][i],1e-10);
});

test('Nested cylinder phase matches absolute self-spin minus carrier motion',()=>{
  const m=model();run(m,3);
  const oldPhase=m.state.phase,oldLocal=m.state.cylinders.map(c=>c.phase);
  m.advance(1/240,true,.5);
  const carrierDelta=wrap(m.state.phase-oldPhase);
  m.state.cylinders.forEach((c,i)=>close(wrap(c.phase-oldLocal[i])+carrierDelta,c.spin/240,1e-10));
});

test('Removing drive makes rotor energy decrease monotonically without crossing through zero',()=>{
  for(const speed of [.5,-.5]){
    const m=model();run(m,8,true,speed);
    let last=Math.abs(m.state.omega),active=true;
    for(let i=0;i<7200&&active;i++){
      active=m.advance(1/60,false,0);
      const next=Math.abs(m.state.omega);
      assert.ok(next<=last+1e-12);
      assert.ok(m.state.omega===0||m.state.omega*speed>0);
      assert.equal(m.state.torque,0);
      last=next;
    }
    assert.equal(active,false);
    assert.equal(m.state.omega,0);assert.equal(m.state.wind,0);
    assert.ok(m.state.cylinders.every(c=>c.spin===0));
    assert.equal(m.state.mode,'Stopped');
  }
});

test('Still air with wind enabled eventually becomes exact idle',()=>{
  const m=model();run(m,5);
  let active=true;
  for(let i=0;i<7200&&active;i++)active=m.advance(1/60,true,0);
  assert.equal(active,false);assert.equal(m.state.omega,0);assert.equal(m.state.wind,0);
  assert.ok(m.state.cylinders.every(c=>c.spin===0));
});

test('Immediate safety stop clears rates and fractional-step backlog, preserving or resetting pose deliberately',()=>{
  const m=model();run(m,2);m.advance(.001,true,.5);
  const phase=m.state.phase,local=m.state.cylinders.map(c=>c.phase);
  m.stop();close(m.state.phase,phase);
  m.state.cylinders.forEach((c,i)=>{close(c.phase,local[i]);assert.equal(c.spin,0)});
  assert.equal(m.state.omega,0);assert.equal(m.state.wind,0);assert.equal(m.state.acceleration,0);
  assert.equal(m.advance(0,false,0),false);
  m.reset();assert.equal(m.state.phase,0);assert.ok(m.state.cylinders.every(c=>c.phase===0));
});

test('Long mixed-direction operation with actual CAD offsets remains finite and bounded',()=>{
  const m=create({axis:{x:.242,z:-.970},cylinders:[{x:.19985,z:.00785},{x:-.09313,z:-.17699},{x:-.10672,z:.16915}]});
  for(let i=0;i<18000;i++){
    const requested=[1,-1,.2,-.35,0][Math.floor(i/900)%5];
    m.advance(1/60,true,requested);
    const s=m.state;
    assert.ok(Number.isFinite(s.phase)&&Number.isFinite(s.omega)&&Number.isFinite(s.torque));
    assert.ok(Math.abs(s.omega)<10,'Illustrative torque and loads remain stable');
    for(const c of s.cylinders)assert.ok(Number.isFinite(c.phase)&&Number.isFinite(c.spin)&&Number.isFinite(c.torque));
  }
});

test('Pure force evaluation does not mutate supplied cylinder positions or spin commands',()=>{
  const options={axis:{x:1,z:0},cylinders:arms.map(a=>({...a})),spins:[1,-2,3],phase:.4,wind:.6,omega:.1};
  const before=JSON.stringify(options);computeForces(options);assert.equal(JSON.stringify(options),before);
});
