"use client";

import { useEffect, useRef } from "react";
import { useExperience } from "./experience-store";

const VERTEX = `attribute vec2 a_pos;void main(){gl_Position=vec4(a_pos,0.,1.);}`;

// Domain-warped fbm "liquid prism" with three interaction layers:
// pointer warp + glow, click shockwave ring, and scroll parallax.
const FRAGMENT = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec2 u_pulsePos;
uniform float u_pulse;
uniform float u_scroll;

float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x),u.y);
}
float fbm(vec2 p){
  float v=0.,a=.5;
  for(int i=0;i<5;i++){v+=a*noise(p);p=p*2.02+vec2(1.7,9.2);a*=.5;}
  return v;
}
vec3 prism(float t){return .5+.5*cos(6.28318*(t+vec3(0.,.33,.67)));}

void main(){
  vec2 uv=gl_FragCoord.xy/u_res;
  vec2 p=(gl_FragCoord.xy-.5*u_res)/u_res.y;
  p.y+=u_scroll;
  vec2 m=(u_mouse-.5*u_res)/u_res.y;
  m.y+=u_scroll;
  vec2 pp=(u_pulsePos-.5*u_res)/u_res.y;
  pp.y+=u_scroll;

  float t=u_time*.05;
  float d=length(p-m);

  vec2 q=vec2(fbm(p*1.5+t),fbm(p*1.5-t+3.1));
  vec2 r=vec2(fbm(p*1.7+2.*q+vec2(1.7,9.2)+t*1.3),fbm(p*1.7+2.*q+vec2(8.3,2.8)-t));
  r+=.45*exp(-d*3.)*normalize(p-m+1e-4);

  float f=fbm(p*1.3+2.4*r);
  vec3 col=prism(f*1.15+t*.7+length(r)*.35);
  col*=smoothstep(.2,.95,f)*.5;

  col+=prism(t+.5+d)*exp(-d*4.5)*.16;

  float pd=length(p-pp);
  float ring=exp(-pow((pd-u_pulse*1.4)*12.,2.))*(1.-u_pulse);
  col+=prism(t+pd*.8)*ring*.45;

  float vig=1.-.9*dot(uv-.5,uv-.5);
  col=mix(vec3(.018),col,.92)*vig;
  gl_FragColor=vec4(col,1.);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function VividCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!canvas || !gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const u = (name: string) => gl.getUniformLocation(program, name);
    const uRes = u("u_res");
    const uTime = u("u_time");
    const uMouse = u("u_mouse");
    const uPulsePos = u("u_pulsePos");
    const uPulse = u("u_pulse");
    const uScroll = u("u_scroll");

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Half-resolution: the field is soft, so this costs nothing visually and keeps mobile cool.
    const scale = Math.min(window.devicePixelRatio || 1, 2) * 0.5;

    const resize = () => {
      canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
      canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();

    const target = { x: canvas.width * 0.5, y: canvas.height * 0.6 };
    const mouse = { ...target };
    const pulse = { x: 0, y: 0, start: -10 };

    const toCanvas = (clientX: number, clientY: number) => ({
      x: clientX * scale,
      y: canvas.height - clientY * scale,
    });

    const onMove = (e: PointerEvent) => {
      const pt = toCanvas(e.clientX, e.clientY);
      target.x = pt.x;
      target.y = pt.y;
      document.documentElement.style.setProperty("--vivid-x", `${e.clientX}px`);
      document.documentElement.style.setProperty("--vivid-y", `${e.clientY}px`);
    };
    const onDown = (e: PointerEvent) => {
      const pt = toCanvas(e.clientX, e.clientY);
      pulse.x = pt.x;
      pulse.y = pt.y;
      pulse.start = performance.now();
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });

    let raf = 0;
    const started = performance.now();
    const frame = (now: number) => {
      mouse.x += (target.x - mouse.x) * 0.06;
      mouse.y += (target.y - mouse.y) * 0.06;
      const pulseT = Math.min((now - pulse.start) / 1400, 1);

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, reduceMotion ? 12 : (now - started) / 1000);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform2f(uPulsePos, pulse.x, pulse.y);
      gl.uniform1f(uPulse, pulseT);
      gl.uniform1f(uScroll, -window.scrollY * 0.00035);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (!reduceMotion && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    const onScrollStatic = () => {
      if (reduceMotion) raf = requestAnimationFrame(frame);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("scroll", onScrollStatic, { passive: true });
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScrollStatic);
      document.removeEventListener("visibilitychange", onVisibility);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buffer);
    };
  }, []);

  return <canvas ref={ref} className="vivid-backdrop" aria-hidden="true" />;
}

export function VividBackdrop() {
  const experience = useExperience();
  return experience === "vivid" ? <VividCanvas /> : null;
}
