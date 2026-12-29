// A local, procedural WebGL mesh. Preserve the artwork when GPU access is unavailable.
const image = document.querySelector('.hero img, .brand-hero img, .view img');
if (image) {
  try { mountHand(image); }
  catch (err) { console.warn('Using static hand artwork', err); }
}

function mountHand(image) {
  const canvas = document.createElement('canvas');
  canvas.className = 'hand-scene';
  const gl = canvas.getContext('webgl', { antialias:true, alpha:true, depth:true });
  if (!gl) return;
  const program = gl.createProgram();
  function shader(type, code) {
    const stage = gl.createShader(type);
    gl.shaderSource(stage, code);
    gl.compileShader(stage);
    if (!gl.getShaderParameter(stage, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(stage));
    gl.attachShader(program, stage);
    gl.deleteShader(stage);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 position, normal;
    attribute vec2 grid;
    attribute float gold;
    uniform vec2 angle, drift;
    uniform float clock;
    varying float glow;
    varying vec3 n;
    varying vec2 uv;
    varying float accent;
    vec3 turn(vec3 p){
      vec2 c=cos(angle), s=sin(angle);
      p.xz=mat2(c.x,s.x,-s.x,c.x)*p.xz;
      p.yz=mat2(c.y,s.y,-s.y,c.y)*p.yz;
      return p;
    }
    void main(){
      vec3 p=turn(position);
      gl_Position=vec4(p.xy,-p.z,1.12-p.z*.21);
      gl_Position.xy+=drift*gl_Position.w;
      float scan=position.y-.93*sin(clock*1.25);
      glow=position.y<-.82 ? pow(max(0.,cos(grid.x*.06545-clock*2.)),10.)
                           : .36*exp(-scan*scan*165.);
      n=turn(normal); uv=grid; accent=gold;
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying float glow;
    varying vec3 n;
    varying vec2 uv;
    varying float accent;
    void main(){
      vec3 N=normalize(n);
      float rim=pow(1.-abs(N.z),2.);
      float lit=max(dot(N,normalize(vec3(-.55,.65,.45))),0.);
      vec2 d=abs(fract(uv+.5)-.5);
      float wire=1.-smoothstep(.012,.066,min(d.x,d.y));
      vec3 tint=mix(vec3(.12,.87,1.),vec3(1.,.53,.13),accent);
      vec3 color=vec3(.012,.07,.12)+tint*(.10+.31*lit+.32*wire+rim+.58*accent);
      color+=vec3(.66,.95,1.)*pow(lit,24.)*.65;
      gl_FragColor=vec4(color+glow*tint,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const rotation = gl.getUniformLocation(program,'angle');
  const vertices = [];
  const tau = 2*Math.PI;
  // Sweep elliptical cross sections through the palm and each finger.
  function surface(rows, cols, vertex) {
    let previous;
    for (let j=0;j<=rows;j++) {
      const row=[];
      for (let i=0;i<=cols;i++) {
        row.push(vertex(j,i/cols*tau));
        if (j && i) vertices.push(...previous[i-1],...previous[i],...row[i],
          ...previous[i-1],...row[i],...row[i-1]);
      }
      previous=row;
    }
  }
  function sweep(sections) {
    surface(sections.length-1,32,(j,a)=>{
      const [x,y,z,r,depth=r]=sections[j];
      const lo=sections[Math.max(0,j-1)], hi=sections[Math.min(sections.length-1,j+1)];
      const c=Math.cos(a), s=Math.sin(a);
      const slope=(hi[2]-lo[2])*s+(hi[0]-lo[0])*c+hi[3]-lo[3];
      return [x+r*c,y,z+depth*s,c,-slope/Math.max(.015,hi[1]-lo[1]),s*r/depth,a/tau*16,j,0];
    });
  }
  sweep([[0,-.81,0,.23,.115],[0,-.68,0,.24,.13],[0,-.55,0,.30,.15],
    [-.02,-.42,0,.37,.16],[-.015,-.29,0,.405,.155],[0,-.16,0,.405,.145],
    [0,-.03,0,.39,.12],[0,.055,0,.32,.09],[0,.09,0,.02,.01]]);
  for (const [x,lean,h,r] of [[-.285,-.095,.81,.092],[-.091,-.018,.96,.097],
    [.106,.058,.86,.09],[.288,.115,.62,.076]]) {
    const profile=[1.08,1,.96,.92,.98,.9,.83,.87,.8,.75,.60,0];
    sweep(profile.map((width,j)=>{
      const t=j===11 ? 1 : j*.097;
      return [x+lean*t,-.062+(h+.062)*t,.105*t*t,r*width+.0001];
    }));
  }
  sweep([[-.22,-.53,.06,.08],[-.31,-.43,.085,.14],[-.415,-.33,.12,.136],
    [-.51,-.235,.145,.116],[-.59,-.14,.16,.11],[-.66,-.045,.18,.105],
    [-.715,.045,.19,.083],[-.73,.105,.19,.048],[-.73,.125,.19,.001]]);
  // Layered floating scanner rings with amber alignment marks.
  for (const [radius,y,width] of [[.245,-.755,.018],[.48,-.84,.009],[.69,-.9,.006]]) {
    surface(96,8,(j,b)=>{
      const a=tau*j/96, c=Math.cos(a),s=Math.sin(a),w=Math.cos(b);
      return [(radius+width*w)*c,y+width*Math.sin(b),(radius+width*w)*s*.62,
        c*w,Math.sin(b),s*w,j,b, radius<.3 || j%24<5 ? 1:0];
    });
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  for (const [key,size,offset] of [['position',3,0],['normal',3,3],['grid',2,6],['gold',1,8]]) {
    const loc=gl.getAttribLocation(program,key);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc,size,gl.FLOAT,false,36,offset*4);
  }
  gl.enable(gl.DEPTH_TEST);
  const title='Drag or use arrow keys to rotate the 3D hand. Double-click or press Home to reset.';
  canvas.title=title;
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label',title);
  canvas.setAttribute('role','img');
  const drift=gl.getUniformLocation(program,'drift');
  const clock=gl.getUniformLocation(program,'clock');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const events=new AbortController();
  const options={signal:events.signal};
  let yaw=.26, pitch=-.28, x=0, y=0;
  let targetYaw=yaw, targetPitch=pitch, dx=0, dy=0;
  // Only scale decorative rendering. Keep camera inference independent of UI load.
  const modest = navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4;
  const idleInterval = modest ? 96 : 48;
  const oversample = modest ? 1 : 2;
  let frame=0, last=0, visible=false, drag=null, wasReduced=reduced.matches;
  let idleTimer, following=false;

  function wake(){
    clearTimeout(idleTimer);
    if (!frame && visible && !document.hidden) frame=requestAnimationFrame(draw);
  }
  function draw(now){
    frame=0;
    if (!visible || document.hidden || gl.isContextLost()) return;
    if (wasReduced!==reduced.matches) {
      wasReduced=reduced.matches;
      reset();
    }
    const moving=Math.abs(yaw-targetYaw)+Math.abs(pitch-targetPitch)+
      Math.abs(dx-x)+Math.abs(dy-y)>.001;
    // Render idle scanner motion at a lower rate than pointer interaction.
    if (!reduced.matches && !moving && now-last<idleInterval) {
      idleTimer=setTimeout(wake,idleInterval-(now-last));
      return;
    }
    const blend=reduced.matches ? 1 : 1-Math.exp(-Math.min(70,now-last)/85);
    last=now;
    yaw+=(targetYaw-yaw)*blend;
    pitch+=(targetPitch-pitch)*blend;
    x+=(dx-x)*blend;
    y+=(dy-y)*blend;
    const t=reduced.matches ? 0 : now*.001;
    const size=Math.min(1024, Math.round(canvas.clientWidth*Math.min(2.5,devicePixelRatio*oversample)));
    if (!size) return;
    if (size!==canvas.width) canvas.width=canvas.height=size;
    gl.viewport(0,0,size,size);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(clock,t);
    gl.uniform2f(rotation,yaw+.045*Math.sin(t*.9),pitch+.025*Math.sin(t*1.35));
    gl.uniform2f(drift,x,y+.023*Math.sin(t*1.65));
    gl.drawArrays(gl.TRIANGLES,0,vertices.length/9);
    if (!reduced.matches) wake();
  }
  function update(a,b,offsetX=0,offsetY=0){
    targetYaw=a;
    targetPitch=Math.max(-.95,Math.min(.95,b));
    dx=offsetX; dy=offsetY;
    wake();
  }
  function reset(){following=false;update(.26,-.28);}
  canvas.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0) return;
    following=false;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,a:yaw,b:pitch};
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({preventScroll:true});
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  window.addEventListener('pointermove',e=>{
    if (!visible || !e.isPrimary) return;
    if (drag) {
      if (drag.id===e.pointerId) update(drag.a-(e.clientX-drag.x)*.014,drag.b+(e.clientY-drag.y)*.012);
    } else if (e.pointerType==='mouse') {
      following=true;
      const u=2*e.clientX/innerWidth-1, v=2*e.clientY/innerHeight-1;
      // Direct input stays available without floating, easing or continuous redraw.
      if (reduced.matches) return update(.26-.42*u,-.28+.22*v,.04*u,-.025*v);
      // Follow the cursor without jumping a full turn after a long drag.
      const a=.26-.72*u;
      update(a+tau*Math.round((yaw-a)/tau),-.28+.4*v,.085*u,-.055*v);
    }
  },options);
  document.documentElement.addEventListener('pointerleave',()=>{
    if (following && !drag) reset();
  },options);
  canvas.ondblclick=reset;
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[.18,0],ArrowRight:[-.18,0],ArrowUp:[0,-.12],ArrowDown:[0,.12]}[e.key];
    if (e.key==='Home') reset();
    else if (delta) { following=false; update(targetYaw+delta[0],targetPitch+delta[1]); }
    else return;
    e.preventDefault();
  };
  reduced.addEventListener('change',reset,options);
  document.addEventListener('visibilitychange',wake,options);
  const observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    wake();
  });
  const resize=new ResizeObserver(wake);
  canvas.onwebglcontextlost=()=>{
    events.abort();
    clearTimeout(idleTimer);
    cancelAnimationFrame(frame);
    observer.disconnect();
    resize.disconnect();
    canvas.remove();
    image.hidden=false;
  };
  image.after(canvas);
  image.hidden=true;
  observer.observe(canvas);
  resize.observe(canvas);
}
