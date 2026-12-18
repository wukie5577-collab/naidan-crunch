export function startRoom({
  Sphere,
  Raycaster,
  scatter,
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
 <div id="desk"><label><button id="material"></button>Near<input type="range" min="0.6" max="4" step=".01" id="range" aria-label="Horizontal distance">Far</label>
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
  // Layer the toy's sampled textures, leaving the classic mode untouched.
  function layer(kind, delay, level, rate) {
    const src = ctx.createBufferSource(),
      gain = ctx.createGain();
    src.buffer = audio.texture(kind);
    src.playbackRate.value = rate;
    const start = ctx.currentTime + delay,
      end = start + src.buffer.duration / rate;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.009);
    gain.gain.setTargetAtTime(0, end - 0.04, 0.009);
    src.connect(gain).connect(audio.bus);
    src.start(start);
  }
  // Keep the original material engine for press, damage, release and friction.
  function nextMaterial() {
    const choices = Array.from(get("modes").children);
    const current = choices.findIndex(
      (button) => button.getAttribute("aria-pressed") === "true",
    );
    choices[(current + 1) % choices.length].click();
    get("material").textContent = physics.mode.name;
  }
  get("material").textContent = physics.mode.name;
  get("material").onclick = nextMaterial;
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
  function squeeze(hit) {
    if (physics.mode.voice === "foam") physics.mode.threshold = 99;
    if (physics.grips.size) return;
    const grip = {
      p: new Vector(0.43, 0.12, 0.87),
      n: new Vector(0.42, 0, 0.91),
      drag: new Vector(),
      time: 0,
      speed: 0,
      force: 0,
    };
    if (hit) {
      grip.p.copy(hit);
      grip.n.copy(hit).normalize();
    }
    physics.grips.set(1, grip);
    if (!hit)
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
    if (xr.isPresenting) return;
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
      anchor = true;
      radius = 1.15;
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
    trigger = null;
    panel.visible = false;
    grab = null;
    held = false;
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    center();
    resize();
  });
  // Render controls in the stereo scene. DOM overlays disappear in immersive VR.
  const ui = document.createElement("canvas");
  ui.width = 1200;
  ui.height = 240;
  const g = ui.getContext("2d"),
    tex = new Texture(ui);
  const panel = new Mesh(
    new Plane(1.2, 0.24),
    new Material({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  panel.renderOrder = 100;
  panel.visible = false;
  scene.add(panel);
  let anchor = true,
    previous = "",
    trigger = null;
  // Rounded glove with articulated proximal, middle and distal finger joints.
  const ball = new Sphere(1, 14, 10);
  function glove(hand, index) {
    const palm = new Group();
    hand.add(palm);
    palm.visible = false;
    const cream = toy.children[0].material.clone();
    cream.onBeforeCompile = () => {};
    cream.color.setHex(0xffefd7);
    const cuff = cream.clone();
    cuff.color.setHex(0xf47625);
    function part(parent, material, x, y, z, w, h, d) {
      const shape = new Mesh(ball, material);
      shape.position.set(x, y, z);
      shape.scale.set(w, h, d);
      parent.add(shape);
    }
    part(palm, cream, 0, 0, 0, 0.048, 0.024, 0.056);
    part(palm, cuff, 0, -0.002, 0.048, 0.044, 0.026, 0.023);
    part(palm, cream, 0, -0.002, 0.065, 0.035, 0.021, 0.022);
    const digits = [];
    for (let i = 0; i < 5; i++) {
      const thumb = i === 4;
      let parent = palm;
      const joints = [];
      for (let j = 0; j < 3; j++) {
        const joint = new Group();
        parent.add(joint);
        if (!j) {
          joint.position.set(
            thumb ? -0.035 : (i - 1.5) * 0.021,
            thumb ? 0.008 : 0,
            thumb ? 0.012 : -0.037 + Math.abs(i - 1) * 0.004,
          );
          joint.rotation.y = thumb ? 0.88 : (1.5 - i) * 0.085;
        } else joint.position.z = -joints[j - 1].length;
        const length = [0.035, 0.025, 0.02][j] * [1, 1.08, 1, 0.8, 0.88][i];
        const width = (thumb ? 0.016 : 0.012) - 0.001 * j;
        part(
          joint,
          cream,
          0,
          0,
          -length * 0.5,
          width,
          width,
          length * 0.5 + 0.006,
        );
        joints.push({ joint, length });
        parent = joint;
      }
      digits.push(joints);
    }
    hand.addEventListener("connected", (e) => {
      palm.scale.x = e.data.handedness === "left" ? -1 : 1;
      palm.visible = true;
    });
    hand.addEventListener("disconnected", () => (palm.visible = false));
    return (dt) => {
      const holding = grab === hand,
        pressing = trigger === hand;
      palm.position.set(
        0,
        holding ? -0.068 : -0.035,
        holding ? -0.091 : -0.015,
      );
      palm.rotation.z = palm.scale.x * 0.24;
      for (let i = 0; i < 5; i++)
        digits[i].forEach(({ joint }, j) => {
          const flex =
            i === 0
              ? pressing
                ? 1
                : holding
                  ? 0.6
                  : 0.04
              : i === 4
                ? holding
                  ? 0.91
                  : 0.28
                : holding
                  ? 0.82
                  : 0.48;
          const goal = flex * [0.69, 1.08, 0.76][j];
          joint.rotation.x +=
            (goal - joint.rotation.x) * (1 - Math.exp(-dt * 20));
        });
    };
  }
  const ray = new Raycaster();
  function contactPoint(hand) {
    toy.updateWorldMatrix(true, true);
    ray.ray.origin.setFromMatrixPosition(hand.matrixWorld);
    ray.ray.direction.set(0, 0, -1).transformDirection(hand.matrixWorld);
    const hit = ray
      .intersectObjects(toy.children, false)
      .find((h) => h.object.geometry.attributes.rest);
    if (!hit) return null;
    const { a, b, c } = hit.face,
      weights = hit.barycoord,
      rest = hit.object.geometry.attributes.rest;
    const p = new Vector();
    for (const [id, w] of [
      [a, weights.x],
      [b, weights.y],
      [c, weights.z],
    ])
      p.addScaledVector(new Vector().fromBufferAttribute(rest, id), w);
    return p;
  }
  const pads = new WeakMap();
  function vibrate(hand, strength, duration) {
    const pad = pads.get(hand);
    if (!pad) return;
    try {
      const motor = pad.hapticActuators?.[0];
      const request = motor?.pulse
        ? motor.pulse(strength, duration)
        : pad.vibrationActuator?.playEffect?.("dual-rumble", {
            duration,
            strongMagnitude: strength,
            weakMagnitude: strength * 0.65,
          });
      request?.catch(() => {});
    } catch {
      /* Controllers may disconnect during an event. */
    }
  }
  function pressToy(hand) {
    const voice = physics.mode.voice;
    const hit = contactPoint(hand);
    squeeze(hit);
    if (voice === "wafer" || voice === "brittle") {
      for (const grip of physics.grips.values()) {
        physics.rest.forEach((v, i) => {
          const w = Math.max(0, 1 - v.distanceToSquared(grip.p) / 0.18);
          physics.damage[i] = Math.min(
            1,
            physics.damage[i] + w * (trigger ? 0.86 : 0.5),
          );
        });
        scatter(grip);
      }
    }
    const strength = { brittle: 0.82, wafer: 0.62, mochi: 0.32, foam: 0.22 }[
      voice
    ];
    vibrate(hand, strength, voice === "foam" ? 105 : 55);
    if (audio.enabled && (voice === "wafer" || voice === "brittle")) {
      layer(
        voice,
        0.018,
        voice === "brittle" ? 0.21 : 0.175,
        voice === "brittle" ? 1.14 : 0.86,
      );
    }
  }
  let compression = 0,
    size = 0.29;
  function pressure(dt) {
    if ((grab || trigger) && !physics.grips.size) pressToy(trigger || grab);
    const value = trigger ? pads.get(trigger)?.buttons?.[0]?.value || 1 : 0;
    const target = trigger ? 0.55 + 0.45 * value : grab ? 0.36 : 0;
    compression +=
      (target - compression) *
      (1 -
        Math.exp(-dt * (target > compression ? 22 : 14 / physics.mode.rise)));
    const depth = (compression * 0.19) / physics.mode.hard;
    size +=
      ((xr.isPresenting ? 0.089 : 0.29) - size) * (1 - Math.exp(-dt * 18));
    root.scale.set(
      size * (1 - depth),
      size * (1 + depth * 0.46),
      size * (1 + depth * 0.26),
    );
    if (grab || trigger) {
      for (const [side, contact] of physics.grips) {
        contact.time = Math.min(contact.time, 0.22 + 0.68 * target);
        contact.drag.x = -side * target * 0.23;
      }
    }
  }
  const controllers = [];
  function paint(hot) {
    const key = [hot, auto, audio.enabled, physics.mode.name].join();
    if (key === previous) return;
    previous = key;
    g.clearRect(0, 0, 1200, 240);
    g.fillStyle = "#3b1c0c";
    g.beginPath();
    g.roundRect(0, 0, 1200, 240, 40);
    g.fill();
    g.textAlign = "center";
    g.font = "bold 34px sans-serif";
    g.fillStyle = "white";
    g.fillText(
      "GRIP  ·  Hold & move       TRIGGER  ·  Squeeze or select",
      600,
      62,
    );
    [
      physics.mode.name,
      auto ? "Stop" : "Orbit",
      "Center",
      audio.enabled ? "Mute" : "Sound",
      "Exit VR",
    ].forEach((label, i) => {
      g.fillStyle = hot === i ? "#ff962e" : "#ffe6b4";
      g.beginPath();
      g.roundRect(i * 232 + 28, 94, 216, 116, 32);
      g.fill();
      g.fillStyle = "#391a09";
      g.fillText(label, i * 232 + 136, 164, 196);
    });
    tex.needsUpdate = true;
  }
  function point(hand) {
    const origin = panel.worldToLocal(
      new Vector().setFromMatrixPosition(hand.matrixWorld),
    );
    const dir = panel
      .worldToLocal(new Vector(0, 0, -1).applyMatrix4(hand.matrixWorld))
      .sub(origin);
    const t = -origin.z / dir.z;
    if (dir.z >= 0 || t <= 0 || t > 5) return -1;
    origin.addScaledVector(dir, t);
    if (origin.y < -0.09 || origin.y > 0.026 || Math.abs(origin.x) > 0.58)
      return -1;
    return Math.floor((origin.x + 0.58) / 0.232);
  }
  function updatePanel() {
    panel.visible = xr.isPresenting;
    if (!panel.visible) return;
    if (anchor) {
      panel.position
        .copy(eye)
        .addScaledVector(new Vector(forward.x, 0, forward.z).normalize(), 1.18);
      panel.position.y -= 0.69;
      panel.lookAt(eye);
      anchor = false;
    }
    let hot = -1;
    for (const { hand, beam } of controllers) {
      if (!hand.visible) continue;
      const hit = point(hand);
      beam.material.color.setHex(hit >= 0 ? 0xff6500 : 0x853c15);
      if (hit >= 0) hot = hit;
    }
    paint(hot);
  }
  for (let i = 0; i < 2; i++) {
    const hand = xr.getController(i);
    scene.add(hand);
    const beam = new Mesh(
      new Plane(0.004, 2),
      new Material({
        color: 0x853c15,
        side: 2,
        transparent: true,
        opacity: 0.8,
        depthTest: false,
        depthWrite: false,
      }),
    );
    beam.rotation.x = -Math.PI / 2;
    beam.position.z = -1;
    beam.renderOrder = 101;
    const cross = beam.clone();
    cross.rotation.order = "YXZ";
    cross.rotation.z = Math.PI / 2;
    cross.rotation.set(-Math.PI / 2, 0, 0);
    cross.rotateY(Math.PI / 2);
    hand.add(beam, cross);
    controllers.push({ hand, beam, cross, animate: glove(hand, i) });
    for (const action of ["connected", "squeezestart", "selectstart"])
      hand.addEventListener(action, (event) => {
        if (event.data?.gamepad) pads.set(hand, event.data.gamepad);
      });
    hand.addEventListener("disconnected", () => pads.delete(hand));
    hand.addEventListener("selectstart", () => {
      ctx.resume();
      const hit = grab === hand ? -1 : point(hand);
      if (hit === 0) {
        nextMaterial();
        return;
      }
      if (hit === 1) {
        angle = Math.atan2(pos.x, -pos.z);
        radius = Math.hypot(pos.x, pos.z);
        get("orbit").click();
        return;
      }
      if (hit === 2) {
        stop();
        reset();
        pos.copy(eye).addScaledVector(forward, 1.1);
        anchor = true;
        return;
      }
      if (hit === 3) {
        get("audio").click();
        return;
      }
      if (hit === 4) {
        xr.getSession()?.end();
        return;
      }
      if (trigger) return;
      trigger = hand;
      held = true;
      release();
      pressToy(hand);
    });
    function endPress() {
      if (trigger === hand) {
        held = false;
        trigger = null;
        vibrate(hand, 0.18, 29);
        if (!grab) release();
        else
          audio.play("release", physics.grips.get(1), 1, physics.mode.voice, 0);
      }
    }
    hand.addEventListener("selectend", endPress);
    hand.addEventListener("disconnected", endPress);
    hand.addEventListener("squeezestart", () => {
      stop();
      if (!held) release();
      ctx.resume();
      grab = hand;
      pos.set(0, 0.027, -0.135).applyMatrix4(hand.matrixWorld);
      root.lookAt(eye);
      pressToy(hand);
    });
    for (const name of ["squeezeend", "disconnected"])
      hand.addEventListener(name, () => {
        if (grab === hand) {
          grab = null;
          if (!trigger) release();
          vibrate(hand, 0.2, 32);
        }
      });
  }
  const head = camera.matrixWorld.clone(),
    eye = new Vector(),
    forward = new Vector(),
    up = new Vector();
  // Schedule against the audio clock only. Hand motion affects position, never cadence.
  const rub = { speed: 1.9, force: 0.78 };
  let crackAt = 0;
  function crackle() {
    if (!grab && !trigger) return;
    const now = performance.now() / 1000,
      voice = physics.mode.voice;
    // Reuse a single filtered noise contact. Small pressure variations are independent of velocity.
    rub.speed = 1.95 + 0.23 * Math.sin(now * 4.3) + 0.14 * Math.sin(now * 7.7);
    audio.play("pull", rub, 1, voice, 0);
    if (voice !== "wafer" && voice !== "brittle") return;
    const crisp = voice === "brittle";
    crackAt = Math.max(now, crackAt);
    if (crackAt <= now) {
      vibrate(trigger || grab, crisp ? 0.32 : 0.19, crisp ? 19 : 26);
      if (audio.enabled)
        layer(
          voice,
          crackAt - now,
          (crisp ? 0.105 : 0.082) * (0.52 + 0.65 * Math.random()),
          (crisp ? 1.17 : 0.84) * (0.87 + 0.26 * Math.random()),
        );
      crackAt +=
        Math.random() < 0.3
          ? 0.045 + 0.045 * Math.random()
          : 0.125 + 0.19 * Math.random();
    }
  }

  // Stereo overlay in head coordinates, so a source behind the listener remains visible.
  const meter = document.createElement("canvas");
  meter.width = 600;
  meter.height = 220;
  const ink = meter.getContext("2d"),
    display = new Texture(meter);
  display.generateMipmaps = false;
  display.minFilter = 1006;
  const hud = new Mesh(
    new Plane(0.36, 0.132),
    new Material({
      map: display,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
  hud.renderOrder = 105;
  hud.visible = false;
  scene.add(hud);
  const local = new Vector(),
    inverse = head.clone();
  let painted = -Infinity;
  function field(time) {
    hud.visible = xr.isPresenting;
    if (!hud.visible) return;
    hud.position.set(-0.42, 0.3, -1.2).applyMatrix4(head);
    hud.quaternion.setFromRotationMatrix(head);
    if (time - painted < 40 && time >= painted) return;
    painted = time;
    local.copy(pos).applyMatrix4(inverse.copy(head).invert());
    const bearing = Math.atan2(local.x, -local.z);
    const elevation = Math.atan2(local.y, Math.hypot(local.x, local.z));
    ink.clearRect(0, 0, 600, 220);
    ink.fillStyle = "rgba(48,24,12,.87)";
    ink.beginPath();
    ink.roundRect(0, 0, 600, 220, 44);
    ink.fill();
    ink.save();
    ink.translate(112, 110);
    ring(ink, 82, "#ffdfaa88", 4);
    ring(ink, 46, "#ffdfaa55", 3);
    ink.fillStyle = "white";
    ink.beginPath();
    ink.moveTo(0, -21);
    ink.lineTo(14, 12);
    ink.lineTo(-14, 12);
    ink.fill();
    ink.rotate(bearing);
    ink.translate(0, -78);
    ring(ink, 7, "#ffad41", 14);
    ring(ink, 17 + 10 * energy, "#ffdc90", 3);
    ink.restore();
    ink.fillStyle = "#fff6de";
    ink.font = "bold 33px sans-serif";
    ink.fillText(
      local.length().toFixed(2) +
        " m    " +
        Math.round((bearing * 180) / Math.PI) +
        "°",
      232,
      54,
    );
    ink.font = "bold 25px sans-serif";
    ink.fillText(
      (local.z > 0 ? "BEHIND" : "FRONT") +
        "    ELEV " +
        Math.round((elevation * 180) / Math.PI) +
        "°",
      232,
      95,
    );
    ink.fillStyle = "#ffae49";
    for (let i = 0; i < 32; i++) {
      const h = 4 + bins[Math.floor(1.21 ** i)] * 0.31;
      ink.fillRect(232 + i * 10.6, 190 - h, 7, h);
    }
    display.needsUpdate = true;
  }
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
    for (const c of controllers) {
      c.animate(dt);
      c.beam.visible = c.cross.visible =
        xr.isPresenting && grab !== c.hand && (point(c.hand) >= 0 || !grab);
    }
    if (grab) pos.set(0, 0.027, -0.135).applyMatrix4(grab.matrixWorld);
    if (auto) {
      angle += dt * 0.68;
      place();
    }
    pressure(dt);
    crackle();
    if (auto && !held) {
      if (time >= nextBeat) {
        release();
        squeeze();
        nextBeat = time + 920 + Math.random() * 1100;
      } else if (time > nextBeat - 550) release();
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
    updatePanel();
    root.lookAt(eye);
    fft.getByteFrequencyData(bins);
    energy = Math.max(energy * Math.exp(-dt * 5), Math.max(...bins) / 255);
    field(time);
    pulse.position.copy(pos);
    pulse.lookAt(eye);
    pulse.scale.setScalar(((0.92 + energy * 0.48) * size) / 0.29);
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
        wave.scale.setScalar(((0.91 + age * 2.7) * size) / 0.29);
        wave.material.opacity = 0.55 * (1 - age);
      }
    }
    renderer.render(scene, camera);
    if (!xr.isPresenting) draw();
  };
}
