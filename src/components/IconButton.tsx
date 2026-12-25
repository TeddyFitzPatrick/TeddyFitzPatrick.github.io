// Tiny icon button that shows its label as a tooltip
type IconButtonProps = {label: string, onClick: () => void, tooltipPosition: string, children: React.ReactNode};
export default function IconButton({label, onClick, tooltipPosition, children}: IconButtonProps){
    return <button onClick={onClick} aria-label={label}
        className="group relative w-7 h-7 shrink-0 flex items-center justify-center rounded-lg text-white backdrop-blur-sm bg-black/60 shadow-xl hover:cursor-pointer touch-manipulation">
        {children}
        <span aria-hidden className={`absolute left-0 ${tooltipPosition} whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs pointer-events-none opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100`}>
            {label}
        </span>
    </button>
}
