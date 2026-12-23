import '../main.css'
import { useEffect, useRef, useState } from 'react';
import Projects from './Projects.tsx';
import Classes from './Classes.tsx';
import Hero from './Hero.tsx';
import Experience from './Experience.tsx';

const sections = ["home", "projects", "experience", "classes"];
// shared by the nav and footer links
const linkStyle = "hover:text-purple-400 hover:cursor-pointer transition";

export default function Landing() {
    return <div className="space-y-14 flex flex-col items-center">
        <Nav/>
        <Hero/>
        <Projects/>
        <Experience/>
        <Classes/>
        <Footer/>
    </div>
}

function scrollToSection(name: string){
    const navigableSection = document.getElementById(name);
    if (!navigableSection) throw new Error(`Could not find div with id ${name}`);
    const offsetTop = navigableSection.offsetTop;

    window.scrollTo({
        top: offsetTop-100,
        behavior: "smooth"
    });
}

function Nav(){
    return <nav className="fixed top-0 inset-x-0 z-100 h-[5vh] min-h-10 sm:px-4 flex flex-row justify-evenly bg-black/60 backdrop-blur-sm border-b border-white/10">
        {sections.map((name) => <SectionButton name={name} key={name} popup={name === "home" ? "below" : undefined}
            className={`text-xl text-white underline ${linkStyle}`}/>)}
    </nav>
}

function SectionButton({name, className, popup}: {name: string, className: string, popup?: "above" | "below"}){
    const [showPopup, setShowPopup] = useState(false);
    const timeout = useRef<number>(undefined);

    useEffect(() => () => clearTimeout(timeout.current), []);

    const handleClick = () => {
        const offsetTop = document.getElementById(name)?.offsetTop ?? 0;
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        const target = Math.max(0, Math.min(offsetTop - 100, maxScroll));

        if (popup && Math.abs(window.scrollY - target) < 10){
            setShowPopup(true);
            clearTimeout(timeout.current);
            timeout.current = window.setTimeout(() => setShowPopup(false), 750);
        }
        scrollToSection(name);
    }

    return <div className="relative flex justify-center items-center">
        <button onClick={handleClick} className={className}>
            {name}
        </button>
        {popup && <span aria-hidden={!showPopup} className={`absolute whitespace-nowrap rounded-lg px-3 py-1 text-sm text-white shadow-lg pointer-events-none transition duration-200 ${popup === "below" ? "top-full mt-3 origin-top bg-slate-900" : "bottom-full mb-3 origin-bottom bg-slate-700"} ${showPopup ? "opacity-100 scale-100" : "opacity-0 scale-50"}`}>
            <span className={`absolute left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 ${popup === "below" ? "-top-1 bg-slate-900" : "-bottom-1 bg-slate-700"}`}></span>
            already there
        </span>}
    </div>
}

function Footer(){
    return <footer className="w-full bg-slate-900 px-6 py-8 flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-white">
        <a href="https://github.com/TeddyFitzPatrick/TeddyFitzPatrick.github.io/blob/main/LICENSE.md" target="_blank" rel="noreferrer" className={linkStyle}>
            © {new Date().getFullYear()} Teddy FitzPatrick
        </a>
        <div className="flex flex-wrap justify-center gap-4">
            {sections.map((name) => (
                <SectionButton name={name} key={name} popup={name === "classes" ? "above" : undefined}
                    className={linkStyle}/>
            ))}
        </div>
        <div className="flex gap-4">
            <a href="https://github.com/TeddyFitzPatrick" target="_blank" rel="noreferrer" className={linkStyle}>
                GitHub
            </a>
            <a href="https://www.linkedin.com/in/teddyfitzpatrick" target="_blank" rel="noreferrer" className={linkStyle}>
                LinkedIn
            </a>
        </div>
    </footer>
}
