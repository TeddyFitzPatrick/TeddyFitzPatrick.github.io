import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import IconButton from "./IconButton";

// Fixed to the top left corner of the page
export default function BackButton(){
    const navigate = useNavigate();
    // the first page of a visit has the key "default", so there is nothing to go back to
    const isFirstPage = useLocation().key === "default";
    return <div className="fixed left-1 top-1 z-10 font-roboto">
        <IconButton label="Go back" onClick={() => isFirstPage ? navigate("/") : navigate(-1)} tooltipPosition="top-full mt-1">
            <ArrowLeft size={18} className="transition group-hover:scale-110"/>
        </IconButton>
    </div>
}
