import '../main.css'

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
    return <div className="flex flex-col px-6 md:pt-6 max-md:mb-8 w-full" id="classes">
        <p className="text-4xl text-white text-start w-full font-extrabold">
            University Coursework
        </p>
        <p className="text-lg text-white text-start w-full">
            B.S. in Computer Science from the Rochester Institute of Technology
        </p>
        <p className="text-lg text-white text-start w-full">
            Graduated 2026 with a 3.9 GPA
        </p>

        <div className="columns-1 lg:columns-2 2xl:columns-3 gap-6 mt-4">
            {Object.entries(classes).map(([semester, classList]) => (
                <div key={semester} className="break-inside-avoid mb-6 max-md:last:mb-0 rounded-2xl bg-slate-900 p-6 shadow-2xl shadow-purple-900">
                    <h2 className="italic font-bold text-xl mb-3">{semester}</h2>
                    <ClassList classList={classList}/>
                </div>
            ))}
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

// 42

export default Classes
