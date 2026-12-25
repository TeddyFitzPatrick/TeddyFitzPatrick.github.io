import { useRef, useState, useEffect } from "react";

export default function Mandelbrot() {
    const [loading] = useState<boolean>(false);
    return <>
        <div className="w-screen h-screen overflow-x-hidden grid grid-cols-1 2xl:grid-cols-[auto_auto]">
            <div className="w-full h-full flex items-center justify-center">
                {loading && <Loading />}
                <Canvas />
            </div>
            <Controls />
        </div>
    </>
}

function Loading() {
    return <>
        <div className="z-40 h-full max-w-screen max-h-screen aspect-square flex text-center items-center justify-center text-4xl">
            Re-rendering...
        </div>
    </>
}

const CONTROLS = [
    ["Zoom", "Scroll or double-tap"],
    ["Move", "Drag"],
    ["Reset", "Reload the page"],
];

function Controls() {
    return <div className="w-full max-h-screen flex flex-col items-center justify-center p-6 bg-black border-t 2xl:border-t-0 2xl:border-l border-slate-800 font-roboto text-sm text-white">
        <div className="w-60 space-y-4">
            <h1 className="text-xl font-bold">Mandelbrot Zoom</h1>
            <dl className="space-y-2">
                {CONTROLS.map(([action, how]) => (
                    <div key={action} className="flex justify-between">
                        <dt className="font-bold text-purple-400">{action}</dt>
                        <dd className="text-slate-300">{how}</dd>
                    </div>
                ))}
            </dl>
            <p className="text-xs text-slate-400">Requires WebGL 2, which most devices support.</p>
        </div>
    </div>
}

const vertexShaderSource = `#version 300 es
in vec2 a_position;

void main(){
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const fragmentShaderSource = `#version 300 es
// fragment shader precision must be set (e.g. highp "high precision)
precision highp float;

out vec4 outColor;
uniform int u_max_iter;            // ...not sure if this is viable
uniform highp float u_scale;       // how "zoomed in"
uniform highp vec2 u_resolution;   // canvas display size
uniform highp vec2 u_offset;       // shifts the mandelbrot x and y

// look how good this is
int mandelbrot(vec2 offset){
  highp vec2 cords = vec2(0.0, 0.0);
  for (int iter=0; iter<2500; iter++){
    highp float new_x = cords.x * cords.x - cords.y * cords.y + offset.x;
    highp float new_y = 2.0 * cords.x * cords.y + offset.y;
    // diverges
    if (new_x * new_x + new_y * new_y > 4.0){
      return iter;
    }
    cords.x = new_x;
    cords.y = new_y;
  }
  // converges
  return -1;
}

void main(){
  highp vec2 uv = gl_FragCoord.xy / u_resolution;
  highp vec2 complex = uv * u_scale - vec2(0.5 * u_scale) + u_offset;
  // fix for aspect ratio
  highp float aspect = u_resolution.x / u_resolution.y;
  // width > height (desktop)
  if (aspect >= 1.0){
    complex.x *= aspect;
  } else{
    // height > width (mobile)
    complex.y /= aspect;
  }

  int divergence = mandelbrot(complex);
  if (divergence < 0){
    outColor = vec4(0, 0, 0, 1.0);
  } else {
    float color = min(float(divergence), 255.0) / 255.0;
    outColor = vec4(color, color, color, 1.0);
  }
}
`;

function Canvas() {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const maxIter = 1000;

    let scale = 4.0;
    let xOffset = 0;
    let yOffset = 0;

    const glRef = useRef<WebGL2RenderingContext | null>(null);
    const locsRef = useRef<Record<string, WebGLUniformLocation | number | null>>({});
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error(`Could not find canvas`);
        const gl = canvas.getContext("webgl2");
        if (!gl) throw new Error(`Could not get webgl canvas context`);
        glRef.current = gl;
        // compile the vertex and fragment shaders
        const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
        const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);
        // link shaders to a program
        const program = createProgram(gl, vertexShader, fragmentShader);
        // get attr and uniform locations
        locsRef.current.pos = gl.getAttribLocation(program, "a_position");

        locsRef.current.maxIter = gl.getUniformLocation(program, "u_max_iter");
        locsRef.current.res = gl.getUniformLocation(program, "u_resolution");
        locsRef.current.offset = gl.getUniformLocation(program, "u_offset");
        locsRef.current.scale = gl.getUniformLocation(program, "u_scale");
        // initialize and bind buffers
        const posBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
        // vertex array object (vao) -> collection of attribute state
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.enableVertexAttribArray(locsRef.current.pos as number);
        // specify how to pull the data
        const size = 2;          // 2 components per iteration
        const type = gl.FLOAT;   // the data is 32bit floats
        const normalize = false; // don't normalize the data
        const stride = 0;        // 0 = move forward size * sizeof(type) each iteration to get the next position
        const offset = 0;        // start at the beginning of the buffer
        gl.vertexAttribPointer(locsRef.current.pos as number, size, type, normalize, stride, offset);
        // before rendering, match the canvas size to its display size
        resizeCanvasToDisplaySize(gl.canvas as HTMLCanvasElement);
        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
        gl.clearColor(0, 0, 0, 0);
        // we need to convert clip space values to pixels, so set the viewport
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        // pass the canvas resolution to the vertex shader to do the pixels->clip space conversion
        gl.uniform2fv(locsRef.current.res, [gl.canvas.width, gl.canvas.height]);
        gl.uniform1f(locsRef.current.maxIter, maxIter);
        gl.uniform1f(locsRef.current.scale, scale);
        // full-screen quad
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([
                -1, -1,
                1, -1,
                -1, 1,
                -1, 1,
                1, -1,
                1, 1
            ]),
            gl.STATIC_DRAW
        );
        render(gl);
    }, [scale]);
    const render = (gl: WebGL2RenderingContext) => {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    let startDrag: { x: number, y: number } | undefined;
    let isDragging = false;
    const zoom = (event: React.WheelEvent<HTMLCanvasElement>) => {
        const gl = glRef.current;
        if (!gl) throw new Error(`No WebGL on zoom`);
        // mouse coordinates to zoom into
        const { x, y } = getMouseCords(event);
        const flippedy = gl.canvas.height - y;
        const before_x = (x / gl.canvas.width) * scale - 0.5 * scale + xOffset;
        const before_y = (flippedy / gl.canvas.height) * scale - 0.5 * scale + yOffset;
        // change the scale
        scale = (Math.min(scale * Math.exp(-event.deltaY * 0.001), 4.0));

        gl.uniform1f(locsRef.current.scale, scale);
        xOffset = before_x - (x / gl.canvas.width) * scale + 0.5 * scale;
        yOffset = before_y - (flippedy / gl.canvas.height) * scale + 0.5 * scale;
        gl.uniform2fv(locsRef.current.offset, [xOffset, yOffset]);
        render(gl);
    };
    /* web */
    const getMouseCords = (event: React.MouseEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>): { x: number, y: number } => {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error(`No canvas, couldn't get mouse coordinates`);
        const rect = canvas.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
    };
    const getTouchCoords = (event: React.TouchEvent<HTMLCanvasElement>): { x: number; y: number } => {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error(`No canvas, couldn't get touch coordinates`);
        const rect = canvas.getBoundingClientRect();
        const touch = event.touches[0];
        return {
            x: touch.clientX - rect.left,
            y: touch.clientY - rect.top,
        };
    };
    const handleMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
        // ignore non-left-click presses
        if (event.button !== 0) return;
        isDragging = true;
        startDrag = getMouseCords(event);
    };
    const handleMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
        // ignore non-left-click moves
        if (event.button !== 0) return;
        if (!isDragging || !startDrag) return;
        const gl = glRef.current;
        if (!gl) throw new Error(`No WebGL on applying offset`);
        const { x, y } = getMouseCords(event);
        const dx_uv = (x - startDrag.x) / gl.canvas.width;
        const dy_uv = (y - startDrag.y) / gl.canvas.height;
        const aspect = gl.canvas.width / gl.canvas.height;
        xOffset -= dx_uv * scale * aspect;
        yOffset += dy_uv * scale;
        startDrag = { x, y };
        gl.uniform2fv(locsRef.current.offset, [xOffset, yOffset]);
        render(gl);
    };
    const handleMouseRelease = (event: React.MouseEvent<HTMLCanvasElement>) => {
        // ignore non-left-click releases
        if (event.button !== 0) return;
        isDragging = false;
        startDrag = undefined;
    };
    /* mobile */
    const getTouchCords = (e: React.TouchEvent<HTMLCanvasElement>): { x: number, y: number } => {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error(`No canvas, couldn't get mouse coordinates`);
        const rect = canvas.getBoundingClientRect();
        return {
            x: e.touches[0].clientX - rect.left,
            y: e.touches[0].clientY - rect.top,
        };
    };
    let lastMobileTouch = 0;
    const MAX_DOUBLE_CLICK_DELAY = 300;
    const handleTouchStart = (event: React.TouchEvent<HTMLCanvasElement>) => {
        isDragging = true;
        startDrag = getTouchCords(event);
        const now = performance.now();
        const timeSinceLastClick = now - lastMobileTouch;
        lastMobileTouch = now;
        if (timeSinceLastClick > MAX_DOUBLE_CLICK_DELAY){
            return;
        } 
        // prevent zooming twice with a triple click
        lastMobileTouch -= MAX_DOUBLE_CLICK_DELAY;
        const gl = glRef.current;
        if (!gl) throw new Error(`No WebGL on zoom`);
        // mouse coordinates to zoom into
        const { x, y } = getTouchCoords(event);
        const flippedy = gl.canvas.height - y;
        const before_x = (x / gl.canvas.width) * scale - 0.5 * scale + xOffset;
        const before_y = (flippedy / gl.canvas.height) * scale - 0.5 * scale + yOffset;
        // change the scale
        // scale = (Math.min(scale * Math.exp(MOBILE_ZOOM_SPEED * 0.001), 4.0));
        scale = Math.min(scale * 0.5, 4.0);

        gl.uniform1f(locsRef.current.scale, scale);
        xOffset = before_x - (x / gl.canvas.width) * scale + 0.5 * scale;
        yOffset = before_y - (flippedy / gl.canvas.height) * scale + 0.5 * scale;
        gl.uniform2fv(locsRef.current.offset, [xOffset, yOffset]);
        render(gl);
    };
    const handleTouchMove = (event: React.TouchEvent<HTMLCanvasElement>) => {
        if (!isDragging || !startDrag) return;
        const gl = glRef.current;
        if (!gl) throw new Error(`No WebGL on applying offset`);
        const { x, y } = getTouchCords(event);
        const dx_uv = (x - startDrag.x) / gl.canvas.width;
        const dy_uv = (y - startDrag.y) / gl.canvas.height;
        const aspect = gl.canvas.width / gl.canvas.height;
        xOffset -= dx_uv * scale * aspect;
        yOffset += dy_uv * scale;
        startDrag = { x, y };
        gl.uniform2fv(locsRef.current.offset, [xOffset, yOffset]);
        render(gl);
    };
    const handleTouchRelease = () => {
        isDragging = false;
        startDrag = undefined;
    };
    return <>
        <canvas
            onWheel={(e) => zoom(e)}
            onMouseDown={(e) => handleMouseDown(e)}
            onMouseMove={(e) => handleMouseMove(e)}
            onMouseUp={(e) => handleMouseRelease(e)}
            onMouseLeave={(e) => handleMouseRelease(e)}
            onTouchStart={(e) => handleTouchStart(e)}
            onTouchMove={(e) => handleTouchMove(e)}
            onTouchEnd={() => handleTouchRelease()}
            onTouchCancel={() => handleTouchRelease()}
            className="bg-black w-full h-full max-w-screen max-h-screen" ref={canvasRef} />
    </>
}

function createShader(gl: WebGL2RenderingContext, type: GLenum, source: string) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error(`Could not create shader of type ${type} for GLContext ${gl} on source ${source}`);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    const success = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
    if (success) return shader; // compiled the shader successfully
    gl.deleteShader(shader);
    throw new Error(`Could not compile shader of type ${type}, ${gl}, ${source}`);
}

function createProgram(gl: WebGL2RenderingContext, vertexShader: WebGLShader, fragmentShader: WebGLShader) {
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    const success = gl.getProgramParameter(program, gl.LINK_STATUS);
    if (success) return program; // successfully created program and linked shaders
    gl.deleteProgram(program);
    throw new Error(`Could not create program or link shaders`);
}

function resizeCanvasToDisplaySize(canvas: HTMLCanvasElement) {
    // Lookup the size the browser is displaying the canvas in CSS pixels.
    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;
    // Check if the canvas is not the same size.
    const needResize = canvas.width !== displayWidth ||
        canvas.height !== displayHeight;
    if (needResize) {
        // Make the canvas the same size
        canvas.width = displayWidth;
        canvas.height = displayHeight;
    }
    return needResize;
}