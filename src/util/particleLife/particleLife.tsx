import { Particle } from './particle.ts';
import { useEffect, useRef, useState } from "react";
import { simulationVariables } from './simulationParams.ts';
import { ArrowLeft, ChevronDown, ChevronUp, Dices, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

// Canvas variables
let canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D;
const FRAME_RATE = 50;

// Particle life variables
let particles: Particle[] = [];
const COLORS: string[] = ["red", "orange", "yellow", "green", "blue", "purple"];
// five strengths, with a matching description for each
const forceConstants = [-1.6, -0.8, 0, 0.8, 1.6];
const FORCE_LABELS = ["is very repulsed by", "is repulsed by", "is neutral toward", "is somewhat attracted to", "is very attracted to"];
const FORCE_STEP = 0.8;

export type colorMatrix = Map<string, Map<string, number>>;
type Setter<T> = React.Dispatch<React.SetStateAction<T>>;
type Ref<T> = React.RefObject<T>;


// Start the simulation 
function loadSimulation(particleCount: number, forceMatrixRef: Ref<colorMatrix>, setForceMatrix: Setter<colorMatrix>){
    // Generate a force mapping between colors (attraction/repulsion values between different colored particles)
    const initMatrix = generateForceMatrix();
    setForceMatrix(initMatrix);

    // Generate particles
    particles = [];
    generateParticles(particleCount);

    // Start the particle life rendering
    // let iterations = 0;
    // let totalUpdate = 0.0;
    // let totalRender = 0.0;

    const timeBetweenFrames = 1000 / FRAME_RATE;
    const intervalId: NodeJS.Timeout = setInterval(() => {
        if (!forceMatrixRef || !forceMatrixRef.current || Array.from(forceMatrixRef.current.keys()).length === 0){
            // for when react is asynchronously updating forceMatrix state
            gameLoop(initMatrix);
        } else{
            // performance indicators
            gameLoop(forceMatrixRef.current);
            // totalUpdate += u;
            // totalRender += r;
            // iterations += 1;
        }
        // if (iterations !== 0) {
        //     console.log("avg_update: " + (totalUpdate / iterations));
        //     console.log("avg_render: " + (totalRender / iterations));
        // }
    }, timeBetweenFrames);
    return intervalId;
}

// Generates a specified number of particles, each with their own random position and color
function generateParticles(particlesToGenerate: number){
    for (let i = 1; i <= particlesToGenerate; i++){
        particles.push(new Particle(
            getRandomPosition(),
            [0, 0],
            COLORS[Math.floor(Math.random() * COLORS.length)],
            canvas.width,
            canvas.height
        ));
    }
}

// Generate a matrix of attraction and repulsion values between different particle colors with random values
function generateForceMatrix(){
    const forceMatrix = new Map();
    COLORS.forEach(color => {
        // Each color gets its own force mapping to every other color
        forceMatrix.set(color, new Map());
        COLORS.forEach(otherColor => {
            // Set the attraction or repulsion force constant for each pair of colors
            const randomForce = forceConstants[Math.floor(forceConstants.length * Math.random())];
            forceMatrix.get(color)!.set(otherColor, randomForce);
        });
    });
    return forceMatrix
}


// Clear the screen, apply particle logic, and then render the particles
function gameLoop(forceMatrix: colorMatrix){

    // const t0 = performance.now();
    // Apply particle forces, updating positions and velocities
    for (const particle of particles){
        particle.update(forceMatrix, particles);
    }
    // const updateTime = performance.now() - t0;

    // const t1 = performance.now();
    // Render particle(s)
    ctx.fillStyle = `rgba(0, 0, 0, ${simulationVariables.opacity})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const particle of particles){
        particle.render(ctx);
    }
    // const renderTime = performance.now() - t1;
    // return {
    //     updateTime,
    //     renderTime
    // }
}

function getRandomNumber(min: number, max: number){
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getRandomPosition(){
    return [getRandomNumber(Math.floor(canvas.width*0.4), Math.floor(canvas.width*0.6)), 
            getRandomNumber(Math.floor(canvas.height*0.4), Math.floor(canvas.height*0.6))];
}

type Variable = keyof typeof simulationVariables;
type Setting = {
    name: string,
    hint: string,
    variable: Variable,
    min: number,
    max: number,
    step: number,
    ends: [string, string],  // what the far left and far right mean
    inverted?: boolean       // sliding right lowers the variable
};
const SETTINGS: Setting[] = [
    {name: "Friction", hint: "How fast particles slow down", variable: "frictionCoefficient", min: 0, max: 0.2, step: 0.01, ends: ["slippery", "sticky"]},
    {name: "Personal space", hint: "How far apart particles stay", variable: "minRadius", min: 1, max: 50, step: 1, ends: ["crowded", "roomy"]},
    {name: "Size", hint: "How big each particle is", variable: "particleSize", min: 1, max: 10, step: 1, ends: ["tiny", "big"]},
    // the variable is how fast old frames fade, so a low value means long trails
    {name: "Trails", hint: "How long streaks linger", variable: "opacity", min: 0, max: 0.3, step: 0.01, ends: ["short", "endless"], inverted: true},
];
const DEFAULT_VARIABLES = {...simulationVariables};

// Restore the visitor's saved settings
function loadSettings(){
    for (const {variable, min, max} of SETTINGS){
        const saved = localStorage.getItem(variable);
        if (saved === null || Number.isNaN(+saved)) continue;
        simulationVariables[variable] = Math.min(max, Math.max(min, +saved));
    }
    return {...simulationVariables};
}

export function Sliders(){
    const [values, setValues] = useState(loadSettings);
    const [hint, setHint] = useState<string | null>(null);
    // starts minimized on phones, where it would cover most of the particles
    const [isOpen, setIsOpen] = useState(() => (localStorage.getItem("settingsOpen") ?? String(window.innerWidth >= 768)) === "true");

    const changeSetting = (variable: Variable, value: number) => {
        simulationVariables[variable] = value;
        localStorage.setItem(variable, String(value));
        setValues({...simulationVariables});
    }
    const reset = () => {
        SETTINGS.forEach(({variable}) => localStorage.removeItem(variable));
        Object.assign(simulationVariables, DEFAULT_VARIABLES);
        setValues({...simulationVariables});
    }
    const toggleOpen = () => {
        localStorage.setItem("settingsOpen", String(!isOpen));
        setIsOpen(!isOpen);
        setHint(null);
    }
    const toggleLabel = isOpen ? "Minimize settings" : "Show settings";

    return <div onMouseLeave={() => setHint(null)}
        className={`fixed right-1 bottom-1 z-10 flex flex-col gap-3 p-2 rounded-xl shadow-xl backdrop-blur-sm bg-black/75 font-roboto text-xs text-white ${isOpen ? "w-60" : ""}`}>
        {isOpen && <>
            <p className="h-4 text-center">{hint ?? "Drag to change the particles"}</p>
            {SETTINGS.map((setting) => (
                <SettingSlider key={setting.variable} setting={setting} value={values[setting.variable]}
                    onChange={(value) => changeSetting(setting.variable, value)}
                    onPoint={() => setHint(setting.hint)}/>
            ))}
        </>}
        <div className="flex justify-between">
            {isOpen && <button onClick={reset} className="flex items-center gap-1.5 px-1 hover:text-purple-400 hover:cursor-pointer transition">
                <RotateCcw size={14}/> Reset
            </button>}
            <button onClick={toggleOpen} aria-label={toggleLabel} title={toggleLabel} aria-expanded={isOpen}
                className="w-6 h-6 shrink-0 flex items-center justify-center hover:scale-110 hover:cursor-pointer">
                {isOpen ? <ChevronDown size={18}/> : <SlidersHorizontal size={18}/>}
            </button>
        </div>
    </div>
}

type SettingSliderProps = {setting: Setting, value: number, onChange: (value: number) => void, onPoint: () => void};
function SettingSlider({setting, value, onChange, onPoint}: SettingSliderProps){
    const {name, min, max, step, ends, inverted} = setting;
    // inverting mirrors the value within its range; rounding hides floating point error
    const flip = (x: number) => inverted ? +(min + max - x).toFixed(2) : x;
    const position = flip(value);
    const percent = 100 * (position - min) / (max - min);
    // the thumb looks like the experience timeline dots; each browser engine needs its own selector
    const webkitThumb = "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-3 [&::-webkit-slider-thumb]:border-solid [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-purple-400";
    const firefoxThumb = "[&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-3 [&::-moz-range-thumb]:border-solid [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-purple-400";

    return <label onMouseEnter={onPoint} className="block px-1">
        <span className="font-bold">{name}</span>
        <input type="range" min={min} max={max} step={step} value={position}
            onChange={(event) => onChange(flip(+event.target.value))}
            onFocus={onPoint}
            style={{background: `linear-gradient(to right, var(--color-purple-400) ${percent}%, var(--color-slate-700) ${percent}%)`}}
            className={`block w-full h-1.5 my-2 rounded-full appearance-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white ${webkitThumb} ${firefoxThumb}`}/>
        <span aria-hidden className="flex justify-between text-slate-300">
            <span>{ends[0]}</span>
            <span>{ends[1]}</span>
        </span>
    </label>
}

export default function ParticleLife({canvasClasses}: {canvasClasses?: string}){
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const intervalRef = useRef<NodeJS.Timeout | null>(null);
    
    const [forceMatrix, setForceMatrix] = useState<colorMatrix>(new Map([]));
    const forceMatrixRef = useRef<colorMatrix>(forceMatrix);

    useEffect(()=>{
        forceMatrixRef.current = forceMatrix;
    }, [forceMatrix])

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        // Resize the canvas on window resize
        window.addEventListener("resize", function() {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
            // the particles bounce off their stored bounds, so update those too
            for (const particle of particles){
                particle.canvasWidth = canvas.width;
                particle.canvasHeight = canvas.height;
            }
        });
        // Apply a force on click
        canvas.addEventListener("click", function(event){
            let deltaX, deltaY, angle, xDir, yDir
            // grow the push with the canvas (e.g. when zoomed out) so particles travel a similar share of the screen.
            // Smaller screens keep the base strength
            const baseForce = 12, baseDiagonal = 1700;
            const forceMagnitude = baseForce * Math.max(1, Math.hypot(canvas.width, canvas.height) / baseDiagonal);
            for (const particle of particles){
                deltaX = event.clientX - particle.position[0];
                deltaY = event.clientY - particle.position[1] + window.scrollY;
                angle = Math.atan2(deltaY, deltaX);
                xDir = Math.cos(angle);
                yDir = Math.sin(angle);
                particle.velocity[0] += forceMagnitude * xDir;
                particle.velocity[1] += forceMagnitude * yDir;
            }
        });
    }, []);

    useEffect(() => {
        canvas = canvasRef.current as HTMLCanvasElement;
        if (!canvas) return;
        ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        if (!ctx) return;
        // Particle count is set proportional to the screen dimensions
        const particleCount = Math.max(Math.min(1000, 0.0006 * (window.innerWidth * window.innerHeight)), 200);
        intervalRef.current = loadSimulation(particleCount, forceMatrixRef, setForceMatrix);
        return () => {
            if (intervalRef.current != null) clearInterval(intervalRef.current);
        };
    }, []);

    return <div className="w-full h-full font-roboto">
        <canvas ref={canvasRef}
            width={window.innerWidth}
            height={window.innerHeight}
            className={`${canvasClasses} w-full h-full bg-black`}/>
        <div className="absolute left-1 bottom-1 flex items-end gap-1">
            <InteractiveColorGrid forceMatrix={forceMatrix} setForceMatrix={setForceMatrix}/>
            <IconButton label="Randomize forces" onClick={() => setForceMatrix(generateForceMatrix())} tooltipPosition="bottom-full mb-1">
                <Dices size={18} className="transition group-hover:scale-110 group-active:rotate-45"/>
            </IconButton>
        </div>
    </div>
}

export function BackButton(){
    const navigate = useNavigate();
    // the first page of a visit has the key "default", so there is nothing to go back to
    const isFirstPage = useLocation().key === "default";
    return <div className="fixed left-1 top-1 z-10 font-roboto">
        <IconButton label="Go back" onClick={() => isFirstPage ? navigate("/") : navigate(-1)} tooltipPosition="top-full mt-1">
            <ArrowLeft size={18} className="transition group-hover:scale-110"/>
        </IconButton>
    </div>
}

// Tiny icon button that shows its label as a tooltip
type IconButtonProps = {label: string, onClick: () => void, tooltipPosition: string, children: React.ReactNode};
function IconButton({label, onClick, tooltipPosition, children}: IconButtonProps){
    return <button onClick={onClick} aria-label={label}
        className="group relative w-7 h-7 shrink-0 flex items-center justify-center rounded-lg text-white backdrop-blur-sm bg-black/60 shadow-xl hover:cursor-pointer touch-manipulation">
        {children}
        <span aria-hidden className={`absolute left-0 ${tooltipPosition} whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs pointer-events-none opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100`}>
            {label}
        </span>
    </button>
}

function InteractiveColorGrid({forceMatrix, setForceMatrix}: {forceMatrix: colorMatrix, setForceMatrix: Setter<colorMatrix>}){
    const getForceShade = (value: number) => {
        const max = 1.5;
        const intensity = Math.min(Math.abs(value) / max, 1); // 0 → 1

        const channel = Math.round(255 * intensity);

        if (value < 0) {
            return `rgb(${channel}, 0, 0)`; // red only
        } else if (value > 0) {
            return `rgb(0, ${channel}, 0)`; // green only
        } else {
            return `rgb(0, 0, 0)`; // zero = black (or pick neutral)
        }
    };
    const step = FORCE_STEP;
    const min = forceConstants.at(0)!;
    const max = forceConstants.at(-1)!;
    // the square being pointed at, explained in words above the grid
    const [hovered, setHovered] = useState<{from: string, to: string} | null>(null);
    const hoveredForce = hovered ? forceMatrix.get(hovered.from)?.get(hovered.to) : undefined;
    const colorDot = (color: string) => (
        <span style={{backgroundColor: color}} aria-label={color} className="inline-block w-3 h-3 rounded-full align-middle"/>
    );

    const increaseForce = (colorKey: string, color: string) => {
        setForceMatrix(prevMatrix => {
            const updatedMatrix: colorMatrix = new Map(prevMatrix);
            const inner = new Map(updatedMatrix.get(colorKey)!); // clone inner map
            const force = inner.get(color)!;
            const updatedForce =
                Math.min(max, parseFloat((force + step).toFixed(1)));
            inner.set(color, updatedForce);
            updatedMatrix.set(colorKey, inner);
            return updatedMatrix
        })
    }
    const decreaseForce = (colorKey: string, color: string) => {
        setForceMatrix(prevMatrix => {
            const updatedMatrix: colorMatrix = new Map(prevMatrix);
            const inner = new Map(updatedMatrix.get(colorKey)!); // clone inner map
            const force = inner.get(color)!;
            const updatedForce =
                Math.max(min, parseFloat((force - step).toFixed(1)));
            inner.set(color, updatedForce);
            updatedMatrix.set(colorKey, inner);
            return updatedMatrix
        })
    }

    // Minimize/maximize the grid, remembering the choice between visits
    const [isOpen, setIsOpen] = useState(() => localStorage.getItem("colorGridOpen") !== "false");
    const toggleOpen = () => {
        localStorage.setItem("colorGridOpen", String(!isOpen));
        setIsOpen(!isOpen);
    }
    const toggleLabel = isOpen ? "Minimize color grid" : "Show color grid";

    return <>
    {/* Disable context menu popup on right click (for better force decreasing) */}
    <div onContextMenu={(event) => event.preventDefault()} onMouseLeave={() => setHovered(null)}
        className="hidden md:flex flex-col space-y-2 backdrop-blur-sm bg-black/60 p-2 rounded-xl shadow-xl">
        {/* plain-English readout; w-0 min-w-full stops the text from widening the panel */}
        {isOpen && <div className="w-0 min-w-full h-8 flex items-center justify-center text-center text-xs text-white">
            {hovered && hoveredForce !== undefined
                ? <p>{colorDot(hovered.from)} {FORCE_LABELS[forceConstants.indexOf(hoveredForce)]} {colorDot(hovered.to)}</p>
                : <p>Left-click: more attraction<br/>Right-click: more repulsion</p>}
        </div>}

        {isOpen && Array.from(forceMatrix.keys()).reverse().map((colorKey, topIndex) => {
            return (
                <div style={{backgroundColor: colorKey}} 
                    className="w-6 h-6 shrink-0 flex flex-row space-x-2 rounded-sm shadow-xl"
                    key={topIndex}>
                    <div className={`w-6 h-6 shrink-0 rounded-sm ${hovered?.from === colorKey ? "ring-2 ring-white" : ""}`}/>
                    {Array.from(forceMatrix.get(colorKey)!.keys()).map((color, bottomIndex) => {
                        const initialForce = forceMatrix.get(colorKey)!.get(color)!;
                        const bgColor = getForceShade(initialForce);
                        return <button onClick={() => increaseForce(colorKey, color)}
                            onContextMenu={() => decreaseForce(colorKey, color)}
                            onMouseEnter={() => setHovered({from: colorKey, to: color})}
                            onFocus={() => setHovered({from: colorKey, to: color})}
                            onBlur={() => setHovered(null)}
                            aria-label={`${colorKey} ${FORCE_LABELS[forceConstants.indexOf(initialForce)]} ${color}`}
                            style={{backgroundColor: bgColor}}
                            className="w-6 h-6 shrink-0 hover:scale-110 hover:cursor-pointer"
                            key={bottomIndex}/>
                    })}
                </div>
            )
        })}

        {/* Color labels on the bottom */}
        <div className="w-full flex space-x-2">
            <button onClick={toggleOpen} aria-label={toggleLabel} title={toggleLabel}
                className="w-6 h-6 shrink-0 flex items-center justify-center text-white hover:scale-110 hover:cursor-pointer">
                {isOpen ? <ChevronDown size={18}/> : <ChevronUp size={18}/>}
            </button>
            {isOpen && Array.from(forceMatrix.keys()).map((color, index) => {
                return (
                    <div style={{backgroundColor: color}}
                        className={`w-6 h-6 shrink-0 rounded-sm shadow-xl ${hovered?.to === color ? "ring-2 ring-white" : ""}`}
                        key={index}>
                    </div>
                )
            })}
        </div>
    </div>
    </>
}
