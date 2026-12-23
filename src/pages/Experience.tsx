type Experience = {
    date: string,
    title: string,
    company: string,
    desc: string[]
}

export default function Experience(){
    const experiences: Experience[] = [
        {
            date: "January 2026 - March 2026",
            title: "Student Researcher",
            company: "Rochester Institute of Technology",
            desc: [
                "Developed a novel model of actin cable length control inside cells, incorporating a depth-first search component in the simulation protocol to account for the reincorporation of actin into the cytoplasmic pool. Worked on stochastic computational models of cytoskeletal structure self-assembly using Python.",
                "Worked on a team to develop AFCT v2.0, an automata editor in Java with automated feedback on student submissions. Created an editor for generalized nondeterministic finite automata (GNFAs), helping students to understand the equivalence of finite state automata and regular expressions through these intermediary machines."
            ]
        },
        {
            date: "January 2025 - December 2025",
            title: "Algorithms Tutor",
            company: "Rochester Institute of Technology",
            desc: [
                "Tutored students taking Analysis of Algorithms and Computer Science Theory. Offered help sessions for the 200+ student algorithms class, helping students with their Java programming assignments, covering topics such as computational time complexity, greedy algorithms, divide-and-conquer algorithms, dynamic programming, and graph algorithms (e.g., network flow, traversals).",
                "Also tutored students of CS theory, covering topics such as automata theory, computational complexity theory, regular expressions, and Turing machines."
            ]
        },
        {
            date: "June 2025 - August 2025",
            title: "Data Science Intern",
            company: "Excellus BlueCross BlueShield",
            desc: [
                "To expedite and streamline the risk-adjustment process, I developed an NLP tool in Databricks to identify conditions in members' medical chart PDFs. I used scispaCy, an epidemiological named-entity recognition library, to identify prescriptions and diseases. I designed an ETL pipeline for text extraction, cleaning, and normalization using PyTesseract and SQL.",
                "I built a RAG chatbot using LangChain, Databricks' AI/BI Genie, and Meta's Llama to help prospective members choose an insurance plan that best fits their needs."
            ]
        },
        {
            date: "May 2023 - August 2023",
            title: "Software Engineering Intern",
            company: "Picsello",
            desc: [
                "Developed a pricing calculator increasing photographers’ revenue by 40% without client loss. Increased customer acquisition by helping photographers achieve sustainable profits. Designed an elegant UI/UX with Tailwind CSS, JavaScript, and Elixir in the Phoenix web framework. Pushed the full-stack feature to production."
            ]
        }
    ];

    return <div className="w-full flex flex-col items-center px-6 max-md:mb-8" id="experience">
        <p className="text-4xl text-white w-full font-extrabold text-start">
            Experience
        </p>
        <ol className="w-full mt-8">
            {experiences.map((experience, index) => (
                <Tab exp={experience} key={index}/>
            ))}
        </ol>
    </div>
}

function Tab({exp}: {exp: Experience}){
    return <li className="group relative pl-9 md:pl-12 pb-8 last:pb-0">
        {/* line and dot; the dot is centered on the job title, and the line starts at the first dot */}
        <span className="absolute left-2.5 -translate-x-1/2 inset-y-0 group-first:top-9.5 lg:group-first:top-10 w-0.5 bg-slate-900"/>
        <span className="absolute left-0 top-9.5 lg:top-10 -translate-y-1/2 w-5 h-5 rounded-full border-4 bg-purple-400 border-white"/>

        <div className="flex flex-col lg:flex-row rounded-2xl bg-slate-900 p-6 gap-6 shadow-2xl shadow-purple-900">
            {/* who, where and when */}
            <div className="lg:w-72 shrink-0 max-lg:border-b lg:border-r border-slate-700 max-lg:pb-6 lg:pr-6">
                <h3 className="text-xl lg:text-2xl font-extrabold">{exp.title}</h3>
                <p className="text-lg font-semibold text-purple-400">{exp.company}</p>
                <time className="block mt-1 text-sm text-slate-400">{exp.date}</time>
            </div>

            <ul className="flex-1 min-w-0 list-disc pl-5 space-y-3 text-lg marker:text-purple-400">
                {exp.desc.map((item, index) => (
                    <li key={index}>{item}</li>
                ))}
            </ul>
        </div>
    </li>
}
