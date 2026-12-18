export function startRoom({
  renderer,
  scene,
  toy,
  shadow,
  chips,
  audio,
  physics,
  reset,
  sync,
  Camera,
  Group,
  Vector,
  Mesh,
  Plane,
  Material,
  Texture,
}) {
  const get = (id) => document.getElementById(id),
    canvas = renderer.domElement;
  reset();
  document.body.classList.add("room");
  get("space").textContent = "← Classic";
  document.body.insertAdjacentHTML(
    "beforeend",
    `
 <div id="scope">SOUND FIELD<canvas id="radar" width="360" height="360"></canvas><output id="measure"></output><canvas id="fft" width="360" height="76"></canvas></div>
 <div id="guide">Drag toy ↕ ↔ · Drag map for 360° · Wear headphones</div>
 <div id="desk"><label>Near<input type="range" min="0.6" max="4" step=".01" id="range" aria-label="Horizontal distance">Far</label>
 <div><button id="press">Squeeze</button><button id="orbit">Orbit</button><button id="home">Center</button><button id="vr" hidden>Enter VR</button></div></div>`,
  );
  audio.enabled = true;
  audio.unlock();
  sync();
  const ctx = audio.ctx,
    panner = ctx.createPanner(),
    fft = ctx.createAnalyser();
  Object.assign(panner, {
    panningModel: "HRTF",
    distanceModel: "inverse",
    refDistance: 0.7,
    rolloffFactor: 1,
  });
  audio.master.disconnect();
  audio.master.connect(panner).connect(fft).connect(audio.output);
  fft.fftSize = 1024;
  const bins = new Uint8Array(fft.frequencyBinCount);
  const camera = new Camera(55, 1, 0.025, 50),
    root = new Group(),
    xr = renderer.xr;
  root.add(toy, chips);
  root.scale.setScalar(0.29);
  scene.add(root);
  shadow.visible = false;
  const pos = root.position,
    radar = get("radar"),
    range = get("range");
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let angle = 0,
    radius = 1.6,
    auto = false,
    held = false,
    nextBeat = 0,
    last = 0,
    grab = null;
  function place() {
    pos.set(Math.sin(angle) * radius, pos.y, -Math.cos(angle) * radius);
    range.value = radius;
  }
  function stop() {
    auto = false;
    get("orbit").setAttribute("aria-pressed", "false");
  }
  function center() {
    stop();
    angle = 0;
    radius = innerHeight < 550 ? 2.45 : 1.85;
    pos.y = 0;
    place();
    reset();
  }
  center();
  canvas.style.marginTop = "0";
  function resize() {
    if (xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 0.8 ? 68 : 55;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  }
  window.onresize = resize;
  resize();
  function disc(size, paint) {
    const c = document.createElement("canvas");
    c.width = c.height = 1024;
    const g = c.getContext("2d");
    g.translate(512, 512);
    paint(g);
    const mesh = new Mesh(
      new Plane(size, size),
      new Material({
        map: new Texture(c),
        transparent: true,
        depthWrite: false,
        side: 2,
      }),
    );
    mesh.material.map.needsUpdate = true;
    scene.add(mesh);
    return mesh;
  }
  function ring(g, r, color, w) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.strokeStyle = color;
    g.lineWidth = w;
    g.stroke();
  }
  const floor = disc(12, (g) => {
    for (let i = 1; i <= 12; i++) ring(g, 42.5 * i, "#e29453", i % 2 ? 1 : 3);
    for (let i = 0; i < 24; i++) {
      g.rotate(Math.PI / 12);
      g.fillStyle = "#eaad73";
      g.fillRect(0, 0, 1, 510);
    }
  });
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.52;
  floor.material.opacity = 0.52;
  const pulse = disc(1, (g) => ring(g, 498, "#ff8521", 9));
  const waves = Array.from({ length: 3 }, () => {
    const w = pulse.clone();
    w.material = pulse.material.clone();
    scene.add(w);
    return w;
  });
  let waveIndex = 0,
    armed = true;
  let energy = 0;
  function squeeze() {
    if (physics.grips.size) return;
    const grip = {
      p: new Vector(0.43, 0.12, 0.87),
      n: new Vector(0.42, 0, 0.91),
      drag: new Vector(),
      time: 0,
      speed: 0,
      force: 0,
    };
    physics.grips.set(1, grip);
    physics.grips.set(-1, {
      ...grip,
      p: new Vector(-0.43, 0.12, 0.87),
      n: new Vector(-0.42, 0, 0.91),
    });
    physics.event("press", grip);
  }
  function release() {
    if (physics.grips.size) physics.event("release", physics.grips.get(1));
    physics.grips.clear();
    physics.v.fill(0);
  }
  function drag(el, move) {
    el.onpointerdown = (e) => {
      if (e.button) return;
      ctx.resume();
      stop();
      el.setPointerCapture(e.pointerId);
      held = true;
      squeeze();
      move(e);
    };
    el.onpointermove = (e) => {
      if (el.hasPointerCapture(e.pointerId)) move(e);
    };
    el.onlostpointercapture =
      el.onpointercancel =
      el.onpointerup =
        () => {
          held = false;
          release();
        };
  }
  drag(get("press"), () => {});
  drag(canvas, (e) => {
    const k = Math.tan((camera.fov * Math.PI) / 360);
    angle = Math.atan(((2 * e.clientX) / innerWidth - 1) * camera.aspect * k);
    pos.y = clamp(
      (1 - (2 * e.clientY) / innerHeight) * k * radius * Math.cos(angle),
      -1.1,
      2,
    );
    place();
  });
  drag(radar, (e) => {
    const b = radar.getBoundingClientRect(),
      x = e.clientX - b.left - b.width / 2,
      z = e.clientY - b.top - b.height / 2;
    angle = Math.atan2(x, -z);
    radius = clamp((Math.hypot(x, z) * 9) / b.width, 0.6, 4);
    place();
  });
  range.oninput = () => {
    radius = +range.value;
    place();
    if (!auto) squeeze();
  };
  range.onchange = release;
  canvas.onwheel = (e) => {
    radius = clamp(radius + e.deltaY * 0.002, 0.6, 4);
    place();
  };
  get("home").onclick = center;
  get("orbit").onclick = () => {
    ctx.resume();
    auto = !auto;
    nextBeat = 0;
    release();
    get("orbit").setAttribute("aria-pressed", String(auto));
  };
  window.onblur = () => {
    held = false;
    grab = null;
    release();
  };
  const map = radar.getContext("2d"),
    bars = get("fft").getContext("2d");
  function draw() {
    map.setTransform(1, 0, 0, 1, 180, 180);
    map.clearRect(-180, -180, 360, 360);
    for (let i = 1; i <= 4; i++) ring(map, i * 40, "#f3d9b8", 2);
    map.fillStyle = "#713d21";
    map.beginPath();
    map.moveTo(0, -20);
    map.lineTo(13, 11);
    map.lineTo(-13, 11);
    map.fill();
    map.beginPath();
    map.moveTo(0, 0);
    map.lineTo(pos.x * 40, pos.z * 40);
    map.strokeStyle = "#ff892b";
    map.lineWidth = 4;
    map.stroke();
    map.translate(pos.x * 40, pos.z * 40);
    ring(map, 15 + energy * 16, "#ffb75a", 4);
    ring(map, 6, "#fa7215", 12);
    get("measure").value =
      pos.length().toFixed(2) +
      " m · " +
      Math.round((Math.atan2(pos.x, -pos.z) * 180) / Math.PI) +
      "°";
    bars.clearRect(0, 0, 360, 76);
    bars.fillStyle = "#ef7924";
    for (let i = 0; i < 36; i++) {
      let h = 5 + bins[Math.floor(1.18 ** i)] * 0.26;
      bars.fillRect(i * 10, 40 - h / 2, 6, h);
    }
  }
  xr.enabled = true;
  xr.setReferenceSpaceType("local");
  const vr = get("vr");
  navigator.xr
    ?.isSessionSupported("immersive-vr")
    .then((ok) => {
      vr.hidden = !ok;
      if (ok)
        get("guide").textContent =
          "VR · Hold grip to move · Trigger to squeeze";
    })
    .catch(() => {});
  vr.onclick = async () => {
    ctx.resume();
    try {
      const session = await navigator.xr.requestSession("immersive-vr");
      center();
      radius = 0.95;
      place();
      renderer.setClearColor(0xffefd7, 1);
      await xr.setSession(session);
    } catch {
      get("guide").textContent =
        "VR unavailable · Check headset and permissions";
      renderer.setClearColor(0, 0);
    }
  };
  xr.addEventListener("sessionend", () => {
    renderer.setClearColor(0, 0);
    grab = null;
    held = false;
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    center();
    resize();
  });
  for (let i = 0; i < 2; i++) {
    const hand = xr.getController(i);
    scene.add(hand);
    hand.addEventListener("selectstart", () => {
      held = true;
      squeeze();
    });
    hand.addEventListener("selectend", () => {
      held = false;
      release();
    });
    hand.addEventListener("squeezestart", () => {
      stop();
      grab = hand;
    });
    for (const name of ["squeezeend", "disconnected"])
      hand.addEventListener(name, () => {
        if (grab === hand) {
          grab = null;
          release();
        }
      });
  }
  const head = camera.matrixWorld.clone(),
    eye = new Vector(),
    forward = new Vector(),
    up = new Vector();
  function send(node, key, v) {
    for (const axis of "XYZ")
      node[key + axis].setTargetAtTime(
        v[axis.toLowerCase()],
        ctx.currentTime,
        0.009,
      );
  }
  return (time) => {
    const dt = clamp((time - last) / 1000, 0, 0.05);
    last = time;
    if (grab) pos.set(0, 0, -0.32).applyMatrix4(grab.matrixWorld);
    if (auto) {
      angle += dt * 0.68;
      place();
    }
    if ((auto || grab || xr.isPresenting) && !held) {
      if (time >= nextBeat) {
        release();
        squeeze();
        nextBeat = time + (xr.isPresenting && !grab ? 1150 : 690);
      } else if (time > nextBeat - 370) release();
    }
    // The viewer pose is the head center in the same local space as the toy.
    // Keep the last valid pose while tracking is unavailable.
    if (xr.isPresenting) {
      const pose = xr.getFrame()?.getViewerPose(xr.getReferenceSpace());
      if (pose) head.fromArray(pose.transform.matrix);
    } else {
      head.identity();
    }
    eye.setFromMatrixPosition(head);
    forward.set(0, 0, -1).transformDirection(head);
    up.set(0, 1, 0).transformDirection(head);
    if (!ctx.listener.positionX) {
      ctx.listener.setPosition(...eye.toArray());
      ctx.listener.setOrientation(...forward.toArray(), ...up.toArray());
      panner.setPosition(...pos.toArray());
    } else {
      send(ctx.listener, "position", eye);
      send(ctx.listener, "forward", forward);
      send(ctx.listener, "up", up);
      send(panner, "position", pos);
    }
    root.lookAt(eye);
    fft.getByteFrequencyData(bins);
    energy = Math.max(energy * Math.exp(-dt * 5), Math.max(...bins) / 255);
    pulse.position.copy(pos);
    pulse.lookAt(eye);
    pulse.scale.setScalar(0.92 + energy * 0.48);
    pulse.material.opacity = energy * 0.85;
    if (energy < 0.29) armed = true;
    if (energy > 0.34 && armed) {
      const wave = waves[waveIndex++ % waves.length];
      wave.position.copy(pos);
      wave.userData.start = time;
      armed = false;
    }
    for (const wave of waves) {
      const age = (time - (wave.userData.start ?? -2000)) / 1100;
      wave.visible = age < 1;
      if (wave.visible) {
        wave.lookAt(eye);
        wave.scale.setScalar(0.91 + age * 2.7);
        wave.material.opacity = 0.55 * (1 - age);
      }
    }
    renderer.render(scene, camera);
    if (!xr.isPresenting) draw();
  };
}
