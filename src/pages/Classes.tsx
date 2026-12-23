import '../main.css'
import { useRef, useState } from 'react';

function Classes() {
    const classes: Record<string, string[]> = {
        "Fall 2026": [
            "CSCI-631 (Foundations of Computer Vision)",
            "SWEN-261 (Introduction to Software Engineering)",
            "CSCI-472 (Historical & Current Computer Science)",
            "COMM-142 (Introduction to Technical Communication)"
        ],
        "Spring/Summer 2026": [
            "*Studied abroad at the Universität Osnabrück in Germany",
            "Introduction to Computational Linguistics",
            "Foundations of Machine Learning",
            "Introduction to Artificial Intelligence",
            "German as a Foreign Language A2.2",
        ],
        "Fall 2025": [
            "CSCI 250 (Concepts of Computer Systems)",
            "CSCI 344 (Programming Language Concepts)",
            "CSCI 320 (Principles of Data Management)",
            "PHYS 214 (Modern Physics II - Electric Boogaloo)",
            "MLGR 301 (Intermediate German I)",
            "PRFL-282 (Concert Band)",
            "PRFL 290 (Applied Music - Piano)",
            "WREC 6 (Pickleball)"
        ],
        "Spring 2025": [
            "CSCI 331 (Intro to Artificial Intelligence)",
            "MLGR 202 (Beginning German II)",
            "PRFL 290 (Applied Music - Piano)"
        ],
        "Fall 2024": [
            "CSCI 261 (Analysis of Algorithms)",
            "CSCI 251 (Concepts of Parallel & Distributed Systems)",
            "PHYS 213 (Modern Physics)",
            "EEEE 281 (Circuits I)",
            "MLGR 201 (Beginning German I)",
            "PRFL 290 (Applied Music - Piano)",
            "WREC 4 (Badminton)"
        ],
        "Summer 2024": [
            "MATH 251 (Probability & Statistics)"
        ],
        "Spring 2024": [
            "CSCI 243 (The Mechanics of Programming)",
            "CSCI 262 (Intro to CS Theory)",
            "PHYS 212 (University Physics II - E & M)",
            "CHMG 141 (Gen & Analytical Chemistry I)",
            "MATH 241 (Linear Algebra)",
            "FNRT 256 (Applied Music - Piano)"
        ],
        "Fall 2023": [
            "CSCI 140 (Comp Sci for AP Students)",
            "PHYS 207 (Univ I: AP-C Waves)",
            "MATH 190 (Discrete Math for Computing)",
            "POLS 315 (The Presidency)",
            "HIST 125 (Public History & Public Debate)",
            "VISL 120 (Intro to Film)"
        ]
    }
    // keys are listed newest first
    const semesters = Object.keys(classes);
    const [selected, setSelected] = useState("Fall 2026");
    const showAll = selected === "All";

    // Closing a list shortens the page, which can force a scroll and move the tab out from under the cursor.
    // So hold just enough height to keep the scroll position valid. On phones only Show All does this,
    // because under the semester tabs the held height shows up as a large blank gap.
    const section = useRef<HTMLDivElement>(null);
    const [minHeight, setMinHeight] = useState(0);
    const toggle = (name: string) => {
        const { top, bottom } = section.current!.getBoundingClientRect();
        const spaceBelow = document.documentElement.scrollHeight - (bottom + window.scrollY);
        const hold = name === "All" || window.matchMedia("(min-width: 768px)").matches;
        setMinHeight(hold ? Math.max(0, window.innerHeight - top - spaceBelow) : 0);
        setSelected(name === selected ? "" : name);
    }

    // every semester as its own titled list
    const allSemesters = (cardStyle: string) => semesters.map((semester) => (
        <div key={semester} className={cardStyle}>
            <h3 className="italic font-bold text-xl mb-3">{semester}</h3>
            <ClassList classList={classes[semester]}/>
        </div>
    ));

    return <div className="flex flex-col p-6 w-full [overflow-anchor:none]" id="classes" ref={section} style={{minHeight}}>
        <p className="text-4xl text-white text-start w-full font-extrabold">
            University Coursework
        </p>
        <p className="text-lg text-white text-start w-full">
            B.S. in Computer Science from the Rochester Institute of Technology
        </p>
        <p className="text-lg text-white text-start w-full">
            Graduated 2026 with a 3.9 GPA
        </p>

        {/* wide screens: timeline across the top, class list below. Phones: vertical timeline, list under the selection */}
        <div className="flex flex-col md:gap-6 mt-4">
            <ol className="w-full md:flex md:items-start">
                <TimelineItem title="Show All" isOpen={showAll} line="none" onSelect={() => toggle("All")} separateCards>
                    <div className="space-y-4">{allSemesters("rounded-2xl bg-slate-900 p-6")}</div>
                </TimelineItem>
                {semesters.map((semester, index) => (
                    <TimelineItem key={semester}
                        title={semester}
                        isOpen={semester === selected}
                        line={index === 0 ? "first" : index === semesters.length - 1 ? "last" : "middle"}
                        onSelect={() => toggle(semester)}>
                        <ClassList classList={classes[semester]}/>
                    </TimelineItem>
                ))}
            </ol>

            {/* the key replays the fade on each selection */}
            <div key={selected} className="hidden md:block w-full animate-in fade-in duration-200">
                {showAll && (
                    <div className="columns-1 lg:columns-2 2xl:columns-3 gap-6">
                        {allSemesters("break-inside-avoid mb-6 rounded-2xl bg-slate-900 p-6 shadow-2xl shadow-purple-900")}
                    </div>
                )}
                {/* nothing shows when no tab is selected */}
                {classes[selected] && (
                    <div className="w-fit min-w-80 max-w-full rounded-2xl bg-slate-900 p-8 shadow-2xl shadow-purple-900">
                        <ClassList classList={classes[selected]}/>
                    </div>
                )}
            </div>
        </div>
    </div>
}

function ClassList({classList}: {classList: string[]}){
    return <ul className="text-lg text-white space-y-2">
        {classList.map((className, index) => (
            <li key={index}>{className}</li>
        ))}
    </ul>
}

type TimelineItemProps = {title: string, isOpen: boolean, line: "none" | "first" | "middle" | "last", onSelect: () => void, separateCards?: boolean, children: React.ReactNode};

function TimelineItem({title, isOpen, line, onSelect, separateCards, children}: TimelineItemProps){
    const acrossStyle = {
        none: "",
        first: "md:block left-1/2 right-0",
        middle: "md:block inset-x-0",
        last: "md:block left-0 right-1/2",
    }[line];

    return <li className={`relative md:flex-1 transition-all duration-200 ${isOpen ? "max-md:pb-3" : ""}`}>
        {/* line through the dots, wide screens only */}
        <span className={`hidden absolute top-3.5 h-0.5 -translate-y-1/2 bg-slate-900 ${acrossStyle}`}/>

        {/* dot and name are one button */}
        <h2>
            <button onClick={onSelect} aria-expanded={isOpen}
                className="group relative flex items-center gap-4 h-10 hover:cursor-pointer select-none touch-manipulation md:w-full md:h-auto md:flex-col md:gap-2 md:px-1">
                <span className="w-7 flex justify-center items-center shrink-0 md:h-7">
                    <span className={`w-5 h-5 rounded-full border-4 transition-colors duration-150 ${isOpen
                        ? "bg-purple-400 border-white"
                        : "bg-slate-900 border-slate-700 group-hover:border-purple-400"}`}/>
                </span>
                <span className="italic font-bold text-xl md:text-base lg:text-lg md:text-center">
                    {title}
                </span>
            </button>
        </h2>

        {/* phone-only card; animating the grid row lets the height open smoothly */}
        <div className={`md:hidden relative rounded-2xl transition-all duration-200 ${isOpen ? "mt-3 opacity-100" : "opacity-0 invisible"} ${separateCards ? "" : `bg-slate-900 ${isOpen ? "p-6 shadow-2xl shadow-purple-900" : "p-0"}`}`}>
            <div className={`grid transition-all duration-200 ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                <div className="overflow-hidden">{children}</div>
            </div>
        </div>
    </li>
}
// 42

export default Classes
