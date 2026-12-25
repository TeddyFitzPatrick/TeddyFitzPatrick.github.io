// import { StrictMode } from 'react'  <<< Mounts twice on development; not necessarily useful
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import Mandelbrot from './apps/mandelbrot/Mandelbrot.tsx';
import './main.css'

import PageNotFound from './pages/PageNotFound.tsx';
import Landing from './pages/Landing.tsx'
import Chess from './apps/chess/Chess.tsx'
import BackButton from './components/BackButton.tsx';
import {Sliders} from './apps/particleLife/ParticleLife.tsx';
import ParticleLife from './apps/particleLife/ParticleLife.tsx';

import Game from './apps/game/Game.tsx';
import Chat from './apps/chat/Chat.tsx';
import Sheep from './apps/sheep/Sheep.tsx';

const MIPS_VERCEL_URL = `https://mips-interpreter-web-tan.vercel.app/`;

function App(){
    const location = useLocation();
    const currentPath = location.pathname;
    if (currentPath === "/mips") {
        window.location.href = MIPS_VERCEL_URL;
        return null;
    }
    const layouts = new Map([
        ["default", "font-roboto min-h-screen bg-linear-to-br from-orange-500 to-fuchsia-400 text-white flex flex-col items-center"],
        ["/chat", "font-montserrat flex flex-col items-center justify-center w-full min-h-screen"],
        ["/plife", "max-w-screen max-h-screen bg-black"],
        ["/puzzle", "max-w-screen max-h-screen bg-black"],
        ["/mandelbrot", "max-w-screen max-h-screen bg-black"],
        ["/sheep", ""]
    ]);

    return <div className={`${layouts.has(currentPath) ? layouts.get(currentPath) : layouts.get("default")}`}>
        <Routes>
            <Route path="/" element={<Landing/>}/>
            <Route path="/chess" element={<Chess/>}/>
            <Route path="/plife" element={<><BackButton/><Sliders/><ParticleLife canvasClasses='h-screen'/></>}/> 
            <Route path="/chat" element={<Chat/>}/>
            <Route path="/game" element={<><BackButton/><Game/></>}/>
            <Route path="/mandelbrot" element={<><BackButton/><Mandelbrot/></>}/>
            <Route path="/sheep" element={<Sheep/>}/>

            <Route path="/mips" element={<MipsRedirect/>}/>
            {/* 404 Page */}
            <Route path="*" element={<PageNotFound/>}/>
        </Routes>
    </div>
}

function MipsRedirect(){
    const MIPS_INTERPRETER_URL = 'http://mips-interpreter-web-tan.vercel.app/';
    window.location.replace(MIPS_INTERPRETER_URL);  
    return <div></div>  
}

createRoot(document.getElementById('root')!).render(
    <BrowserRouter>
        <App/>
    </BrowserRouter>
)
