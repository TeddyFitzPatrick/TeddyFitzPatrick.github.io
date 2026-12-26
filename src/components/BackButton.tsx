import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import IconButton from "./IconButton";

type BackButtonProps = {
    onClick?: () => void,
    hasEscapeKey?: boolean  // pressing Escape does the same as clicking
};
// Fixed to the top left corner of the page. Goes to the previous page unless given its own onClick
export default function BackButton({onClick, hasEscapeKey = false}: BackButtonProps){
    const navigate = useNavigate();
    // react-router numbers the pages of a visit from 0, so there is nothing to go back to from the first one
    const goBack = () => window.history.state?.idx ? navigate(-1) : navigate("/");
    const handleClick = onClick ?? goBack;
    // Runs every render, since onClick may be different each time
    useEffect(() => {
        if (!hasEscapeKey) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            // holding it down shouldn't go back through several pages
            if (event.key === "Escape" && !event.repeat) handleClick();
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    });
    return <div className="fixed left-1 top-1 z-10 font-roboto">
        <IconButton label="Go back" onClick={handleClick} tooltipPosition="top-full mt-1">
            <ArrowLeft size={18} className="transition group-hover:scale-110"/>
        </IconButton>
    </div>
}
