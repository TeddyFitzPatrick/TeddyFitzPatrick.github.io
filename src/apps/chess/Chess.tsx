import { ref, set, onDisconnect } from "firebase/database";
import { WaitFor, GET, UPDATE, REMOVE, SetOnce, Subscribe, database } from "./networking.js";

import { Fragment, useEffect, useRef, useState } from "react";
import BackButton from "@/components/BackButton";
import IconButton from "@/components/IconButton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ChessKing, Flag, Globe, Handshake, Users } from "lucide-react";
import { motion } from "motion/react";
import { useNavigate, useParams } from "react-router-dom";
import { pieceImages, pieceMovements, Piece, Color } from "./consts.js";
import { Move } from "./move.js";
import { board, castlingRights, enPassant, setBoard, setCastlingRights, setEnPassant } from "./gameState.ts";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>
type PageKey = "SelectGamemode" | "MultiplayerConfiguration" | "Board";
type ChessContext = {
    isMultiplayer: boolean,
    isHosting: boolean
    roomCode: string | undefined,
    color: Color
}
type HeldPiece = {
    rank: number;
    file: number;
    isHolding: boolean;
    x: number;
    y: number;
};
const heldPiece: HeldPiece = {
    rank: -1,
    file: -1,
    isHolding: false,
    x: -1,
    y: -1
};
let chessContext: ChessContext = {
    isMultiplayer: false,
    isHosting: false,
    roomCode: undefined,
    color: Color.WHITE
}

/* Game state */
type Game = {
    isOver: boolean,
    halfMoveClock: number,                // moves since the last capture or pawn move
    positionCounts: Map<string, number>,
    drawOffer: string | null              // color offering a draw (online only)
};
const newGame = (): Game => ({isOver: false, halfMoveClock: 0, positionCounts: new Map(), drawOffer: null});
// Replaced every game, so async code can hold onto its own game and tell when it has ended
let game: Game = newGame();
let moveNumber: number = 0;
// Games are numbered within a room, so a rematch never sees the previous game's data
let gameNumber: number = 0;
// [you, opponent] online, [White, Black] locally
let series: [number, number] = [0, 0];
let moveIndicators: Move[],
    moveHighlights: Move[],
    premove: Move | null = null;
let promotionSelection: number | null = null,
    turnToMove: number = Color.WHITE;

/* Rendering */
let ctx: CanvasRenderingContext2D,
    boardLength: number,
    TILE_SIZE: number;
const LIGHT_SQUARE_COLOR = "rgb(173, 189, 143)";
const DARK_SQUARE_COLOR = "rgb(111, 143, 114)";
// const LIGHT_SQUARE_COLOR = "rgb(227, 193, 111)";
// const DARK_SQUARE_COLOR = "rgb(184, 139, 74)";
const LIGHT_HIGHLIGHT_COLOR = "rgba(173, 216, 230, 0.8)";
const DARK_HIGHLIGHT_COLOR = "rgba(4, 2, 115, 0.5)";
const MOVE_INDICATOR_COLOR = "rgba(57, 220, 57, 0.5)";
const PREMOVE_INDICATOR_COLOR = "rgba(254, 57, 57, 0.5)";
const TIME_BETWEEN_FRAMES = 1_000 / 64;

function resetSeries(){
    gameNumber = 0;
    series = [0, 0];
}

function applyDefaults(UIContext: UIContext){
    game = newGame();
    moveNumber = 0;
    moveHighlights = [];
    moveIndicators = [];
    premove = null;
    promotionSelection = null;
    turnToMove = Color.WHITE;
    setCastlingRights(0b1111);
    setEnPassant(0b0000_0000_0000_0000);
    UIContext.setGameOverText(`...`);
    UIContext.setMoveHistory([]);
    resetBoard(UIContext);
    countPosition();
}

export default function Chess(){
    // invite links (/chess/ABCD) skip straight to joining the room
    const {roomCode} = useParams();
    const [selected, setSelected] = useState<PageKey>(roomCode ? "MultiplayerConfiguration" : "SelectGamemode");
    const [version, setVersion] = useState<number>(0);
    const pages = {
        SelectGamemode: 
            <SelectGamemode setSelected={setSelected}/>,
        MultiplayerConfiguration: 
            <MultiplayerConfiguration setSelected={setSelected}/>,
        Board: 
            <Board key={version} setVersion={setVersion} setSelected={setSelected}/>
    }
    // Fixed to the visible part of the screen (dvh excludes the mobile address bar) so the page never scrolls.
    // The menus may still scroll internally if they don't fit, but the board never does
    return <>
    <div className={`no-page-scroll fixed inset-0 h-dvh flex justify-center items-center-safe overscroll-none bg-slate-800 m-0 p-0
        ${selected === "Board" ? "overflow-hidden touch-none select-none" : "overflow-y-auto"}`} id="body">
        {pages[selected]}
    </div>
    </>;
};

/* Two side by side buttons, picked with the arrow keys or A/D, then Enter. Starts on the left one.
   buttonsRef goes on the element directly around them */
function useButtonPair(){
    const buttonsRef = useRef<HTMLDivElement | null>(null);
    const [highlighted, setHighlighted] = useState<number>(0);
    useEffect(() => {
        const getButton = (index: number) => buttonsRef.current?.children[index] as HTMLButtonElement;
        const handleKeyDown = (event: KeyboardEvent) => {
            // leave browser shortcuts alone, like Alt+Left to go back
            if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
            // and typing
            if (event.target instanceof HTMLInputElement) return;
            const key = event.key.toLowerCase();
            if (key === "arrowleft" || key === "a") getButton(0).focus();
            else if (key === "arrowright" || key === "d") getButton(1).focus();
            // a focused button already handles Enter by itself
            else if (key === "enter" && !(document.activeElement instanceof HTMLButtonElement)) getButton(highlighted)?.click();
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [highlighted]);
    return {buttonsRef, highlighted, setHighlighted};
}
const getGlow = (isHighlighted: boolean) => isHighlighted
    ? "border-cyan-400 shadow-[0_0_40px_-4px] shadow-cyan-400/60"
    : "border-slate-700 shadow-2xl";

function SelectGamemode({setSelected}: {setSelected: Setter<PageKey>}){
    const startLocalGame = (): void => {
        resetSeries();
        setSelected("Board");
        chessContext = {
            isMultiplayer: false,
            isHosting: false,
            roomCode: undefined,
            color: Color.WHITE
        }
    }
    const gotoMultiplayerConfiguration = (): void => {
        setSelected("MultiplayerConfiguration");
    }

    const {buttonsRef, highlighted, setHighlighted} = useButtonPair();

    return <>
    <BackButton/>
    <div ref={buttonsRef} className="flex gap-3 sm:gap-4 lg:gap-6">
        <GamemodeButton label="Local" onClick={startLocalGame} isHighlighted={highlighted === 0} onHighlight={() => setHighlighted(0)}><Users className="size-full" strokeWidth={1.5}/></GamemodeButton>
        <GamemodeButton label="Online" onClick={gotoMultiplayerConfiguration} isHighlighted={highlighted === 1} onHighlight={() => setHighlighted(1)}><Globe className="size-full" strokeWidth={1.5}/></GamemodeButton>
    </div>
    </>
}

type GamemodeButtonProps = {
    label: string,
    onClick: () => void,
    isHighlighted: boolean,
    onHighlight: () => void,
    children: React.ReactNode
};
function GamemodeButton({label, onClick, isHighlighted, onHighlight, children}: GamemodeButtonProps){
    return <motion.button whileTap={{ scale: 0.97 }} onClick={onClick} onFocus={onHighlight}
        // focus follows the mouse, so there's only ever one glowing button
        onMouseEnter={(event) => event.currentTarget.focus()}
        className={`flex aspect-square w-36 sm:w-48 lg:w-64 2xl:w-80 flex-col items-center justify-center gap-4 2xl:gap-6 rounded-xl border bg-slate-900 outline-none transition duration-200 hover:cursor-pointer ${getGlow(isHighlighted)}`}>
        <span className={`size-8 lg:size-12 2xl:size-16 transition-colors ${isHighlighted ? "text-cyan-300" : "text-slate-400"}`}>{children}</span>
        <span className="text-lg lg:text-2xl 2xl:text-3xl font-bold text-white">{label}</span>
    </motion.button>
}

/* The room this tab is hosting. Kept in session storage since the URL alone can't tell a host
   reloading their page (or a phone reopening the tab) apart from a guest following the link */
const HOSTED_ROOM_KEY = "chessHostedRoom";
type HostedRoom = {code: string, color: Color};
function getHostedRoom(): HostedRoom | null {
    return JSON.parse(sessionStorage.getItem(HOSTED_ROOM_KEY) ?? "null");
}

function MultiplayerConfiguration({setSelected}: {setSelected: Setter<PageKey>}){
    const {roomCode: linkRoomCode} = useParams();
    const navigate = useNavigate();
    const [hostRoomCode, setHostRoomCode] = useState<string>("...");
    const [linkCopied, setLinkCopied] = useState<boolean>(false);
    const [isHosting, setIsHosting] = useState<boolean>(false);
    const [hostColor, setHostColor] = useState<Color | null>(null);

    const [isJoining, setIsJoining] = useState<boolean>(false);
    const [joinError, setJoinError] = useState<string>("");

    const {buttonsRef, highlighted, setHighlighted} = useButtonPair();
    const codeInputRef = useRef<HTMLInputElement | null>(null);
    const hasLeft = useRef<boolean>(false);
    const hasOpenedLink = useRef<boolean>(false);

    // Drop the room code from the URL once it's been used, so reloading doesn't rejoin the room
    const clearLink = () => {
        sessionStorage.removeItem(HOSTED_ROOM_KEY);
        navigate("/chess", {replace: true});
    }

    // Delete the room so its link can't lead to an empty game
    const closeRoom = (code: string) => {
        // otherwise closing the tab later would write hostConnected, bringing part of the room back
        onDisconnect(ref(database, `chess/rooms/${code}/playerInfo/hostConnected`)).cancel();
        REMOVE(`chess/rooms/${code}`);
    }
    const goBack = () => {
        hasLeft.current = true;
        if (isHosting) closeRoom(hostRoomCode);
        clearLink();
        setSelected("SelectGamemode");
    }
    // Escape goes back too, and up/down move between creating and joining.
    // Runs every render so that goBack knows about the room being hosted
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") goBack();
            else if (event.key === "ArrowDown") codeInputRef.current?.focus();
            else if (event.key === "ArrowUp") (buttonsRef.current?.firstElementChild as HTMLElement | null)?.focus();
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    });

    const hostRoom = async function(hostColor: Color){
        if (isHosting) return;
        // Generate a random 4-letter room code
        const hostRoomCode = generateRoomCode();
        sessionStorage.setItem(HOSTED_ROOM_KEY, JSON.stringify({code: hostRoomCode, color: hostColor}));
        // Turn the URL into the invite link and copy it to the clipboard
        navigate(`/chess/${hostRoomCode}`, {replace: true});
        copyLink(hostRoomCode);
        setIsHosting(true);
        setHostRoomCode(hostRoomCode);
        console.log("Publishing new room to database");
        // Initialize a new room on firebase
        await UPDATE (`chess/rooms/${hostRoomCode}`, {
            playerInfo: {
                "hostConnected": true,
                "clientConnected": false,
                "hostColor": (hostColor === 1) ? "white" : "black"
            },
            // in case an old room had the same code
            moves: null,
            games: null,
            left: null
        });
        await waitForOpponent({code: hostRoomCode, color: hostColor});
    }
    const copyLink = async (code: string) => {
        try {
            await navigator.clipboard.writeText(`${window.location.origin}/chess/${code}`);
            setLinkCopied(true);
        } catch {
            // no clipboard access, but the link is still in the address bar
            setLinkCopied(false);
        }
    }
    const waitForOpponent = async ({code: hostRoomCode, color: hostColor}: HostedRoom) => {
        setIsHosting(true);
        setHostRoomCode(hostRoomCode);
        setHostColor(hostColor);
        // Update connected status on disconnect
        const hostRef = ref(database, `chess/rooms/${hostRoomCode}/playerInfo/hostConnected`);
        await set(hostRef, true);
        await onDisconnect(hostRef).set(false);
        // Left while the room was still being set up, so clean up what was written since
        if (hasLeft.current) return closeRoom(hostRoomCode);
        // Wait for the opponent to update the joined status to start the game
        await WaitFor(`chess/rooms/${hostRoomCode}/playerInfo/clientConnected`, true);
        // Don't pull the host into a game after they went back
        if (hasLeft.current) return;
        // Player has joined, start the game
        resetSeries();
        clearLink();
        setSelected("Board");
        chessContext = {
            isMultiplayer: true,
            isHosting: true,
            roomCode: hostRoomCode,
            color: hostColor
        }
        console.log("Other player joined, starting game");
    }
    const joinRoom = async function(roomCode: string){
        if (isJoining) return;
        setIsJoining(true);
        setJoinError(await tryJoinRoom(roomCode.trim().toUpperCase()) ?? "");
        setIsJoining(false);
    }
    /* Starts the game, or returns the reason it couldn't */
    const tryJoinRoom = async (joinRoomCode: string): Promise<string | undefined> => {
        if (!/^[A-Z]{4}$/.test(joinRoomCode)) return "Room codes are four letters";
        const room = await GET(`chess/rooms/${joinRoomCode}`).catch(() => undefined);
        if (hasLeft.current) return;
        if (room === undefined) return "Couldn't connect, try again";
        const playerInfo = room?.playerInfo;
        if (!playerInfo?.hostColor) return `Room ${joinRoomCode} doesn't exist`;
        // Links get shared, so don't let a third player into the game
        if (playerInfo.clientConnected) return `Room ${joinRoomCode} is full`;
        // Joining starts from an empty board, so the old game's moves would be replayed onto it
        if (room.games || room.moves) return `Room ${joinRoomCode} has already been played`;
        // Signal to the db that you've connected to the room
        await UPDATE(`chess/rooms/${joinRoomCode}/playerInfo`, {
            clientConnected: true
        });
        // Update connected status on disconnect
        const clientRef = ref(database, `chess/rooms/${joinRoomCode}/playerInfo/clientConnected`);
        await set(clientRef, true);
        await onDisconnect(clientRef).set(false);
        // Start the game
        resetSeries();
        clearLink();
        setSelected("Board");
        chessContext = {
            isMultiplayer: true,
            isHosting: false,
            roomCode: joinRoomCode,
            color: (playerInfo.hostColor === "black") ? Color.WHITE : Color.BLACK
        }
    }
    // Opened from an invite link: join the room, or go back to waiting in it if this tab is the host
    useEffect(() => {
        if (!linkRoomCode || hasOpenedLink.current || isHosting) return;
        hasOpenedLink.current = true;
        const hostedRoom = getHostedRoom();
        if (hostedRoom?.code === linkRoomCode) waitForOpponent(hostedRoom);
        else joinRoom(linkRoomCode);
    // Only the link the page was opened with matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return <>
    <BackButton onClick={goBack}/>
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-6 2xl:p-10 text-center shadow-2xl">
        {isHosting ? <div className="flex w-60 2xl:w-96 flex-col items-center gap-5 2xl:gap-8">
            <p className="text-sm 2xl:text-lg text-slate-400">Room code</p>
            <p className="pl-[0.2em] text-5xl 2xl:text-7xl font-bold tracking-[0.2em]">{hostRoomCode}</p>
            <button onClick={() => copyLink(hostRoomCode)}
                className="w-full rounded-xl bg-white py-3 2xl:py-4 2xl:text-xl font-bold text-slate-900 transition-colors hover:cursor-pointer hover:bg-slate-200">
                {linkCopied ? "Link copied" : "Copy invite link"}
            </button>
            <p role="status" className="animate-pulse text-sm 2xl:text-lg text-slate-400">
                You're {hostColor === Color.WHITE ? "White" : "Black"}<br/>Waiting for opponent...
            </p>
        </div>
        : <div className="flex flex-col items-center gap-5 2xl:gap-8 [@media(max-height:30rem)]:flex-row">
            {/* Picking a color creates the room */}
            <div className="flex flex-col gap-3 2xl:gap-5">
                <h1 className="text-sm 2xl:text-lg text-slate-400">Create a room as</h1>
                <div ref={buttonsRef} className="flex gap-3 2xl:gap-5">
                    {[{color: Color.WHITE, name: "White"}, {color: Color.BLACK, name: "Black"}].map(({color, name}, index) => (
                        <button key={name} onClick={() => hostRoom(color)} onFocus={() => setHighlighted(index)}
                            onMouseEnter={(event) => event.currentTarget.focus()}
                            className={`flex w-28 2xl:w-44 flex-col items-center gap-2 2xl:gap-4 rounded-xl border bg-slate-900 p-3 2xl:p-5 2xl:text-xl font-bold outline-none transition duration-200 hover:cursor-pointer ${getGlow(highlighted === index)}`}>
                            <ChessKing strokeWidth={1.5} className={`my-2 size-12 2xl:size-20 ${color === Color.WHITE ? "fill-white text-slate-400" : "fill-black text-slate-300"}`}/>
                            {name}
                        </button>
                    ))}
                </div>
            </div>
            <p className="text-sm 2xl:text-lg text-slate-500">or</p>
            <form onSubmit={(event) => {
                event.preventDefault();  // don't reload the page
                joinRoom(codeInputRef.current?.value ?? "");
            }} className="flex w-59 2xl:w-93 flex-col gap-3 2xl:gap-5">
                <label htmlFor="roomCode" className="text-sm 2xl:text-lg text-slate-400">Join with a code</label>
                <div className="flex gap-3 2xl:gap-5">
                    <input id="roomCode" type="text" ref={codeInputRef}
                        defaultValue={linkRoomCode} maxLength={4} placeholder="ABCD"
                        autoComplete="off" autoCapitalize="characters" spellCheck={false}
                        onFocus={() => setHighlighted(-1)} onChange={() => setJoinError("")}
                        className="w-28 2xl:w-44 rounded-xl border border-slate-700 bg-slate-800 py-3 2xl:py-4 text-center text-base 2xl:text-xl font-bold uppercase tracking-widest outline-none transition duration-200 placeholder:text-slate-600 focus:border-cyan-400 focus:shadow-[0_0_40px_-4px] focus:shadow-cyan-400/60"/>
                    <button type="submit" disabled={isJoining}
                        className="flex-1 rounded-xl bg-white text-base 2xl:text-xl font-bold text-slate-900 transition-colors enabled:hover:cursor-pointer enabled:hover:bg-slate-200 disabled:opacity-50">
                        {isJoining ? "Joining" : "Join"}
                    </button>
                </div>
                {/* always takes up a line, so an error doesn't move everything */}
                <p role="alert" className="min-h-4 2xl:min-h-6 text-xs 2xl:text-base text-red-400">{joinError}</p>
            </form>
        </div>}
    </div>
    </>
}

function generateRoomCode(): string{
    // Generate a random 4-letter room code
    let roomCode = "";
    for (let i=1; i<=4; i++){
        roomCode += String.fromCharCode('A'.charCodeAt(0) + Math.floor(Math.random() * 26));
    }
    return roomCode;
}

type UIContext = {
    showPromotion: boolean,
    showRestart: boolean,
    gameOverText: string,
    moveHistory: Move[],

    setShowPromotion: Setter<boolean>,
    setShowRestart: Setter<boolean>,
    setGameOverText: Setter<string>,
    setMoveHistory: Setter<Move[]>,
}
function Board({setVersion, setSelected}: {setVersion: Setter<number>, setSelected: Setter<PageKey>}){
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [showPromotion, setShowPromotion] = useState<boolean>(false);
    const [showRestart, setShowRestart] = useState<boolean>(false);
    const [gameOverText, setGameOverText] = useState<string>("...");
    const [moveHistory, setMoveHistory] = useState<Move[]>([]);
    const UIContext: UIContext = {
        showPromotion,
        showRestart,
        gameOverText,
        moveHistory,

        setShowPromotion,
        setShowRestart,
        setGameOverText,
        setMoveHistory
    }
    // testing move history navigation
    /*
    useEffect(() => {
        const navigateMoveHistory = (event: KeyboardEvent): void => {
            if (moveHistory.length <= 1) return;
            const lastPlayedMove: Move = moveHistory.at(-1)!;
            if (event.key === "ArrowLeft"){
                if (moveHistoryIndex >= 0) moveHistoryIndex--;
                lastPlayedMove.undo(setCastlingRights);
                turnToMove *= -1;
            } else if (event.key === "ArrowRight"){
                if (moveHistoryIndex < moveHistory.length - 1) moveHistoryIndex++;
                lastPlayedMove.play(setCastlingRights);
                turnToMove *= -1;
            }
            render();
        };
        window.addEventListener("keydown", navigateMoveHistory);
        return () => {
            window.removeEventListener("keydown", navigateMoveHistory);
        }
    }, [moveHistory]);
    */
    // initialization
    useEffect(() => {
        let renderInterval: NodeJS.Timeout, timestampInterval: NodeJS.Timeout;
        const resizeCanvas = async () => {
            const canvas = canvasRef.current;
            if (!canvas) throw new Error("chess canvas not found");
            // Set the 2d context
            const ctxOrNull = canvas.getContext("2d");
            if (!ctxOrNull) throw new Error(`Could not get 2D rendering context from canvas`);
            ctx = ctxOrNull
            // Fill the screen, leaving room for the move panel: below the board in portrait, beside it in landscape
            const body = document.getElementById("body")!;
            const isPortrait = window.matchMedia("(orientation: portrait)").matches;
            boardLength = isPortrait
                ? Math.min(body.offsetWidth - 32, body.offsetHeight - 236)
                : Math.min(body.offsetWidth - 304, body.offsetHeight - 32);
            // Fit the canvas and the chess squares to match the new window dimensions
            TILE_SIZE = boardLength / 8;
            canvas.width = boardLength;
            canvas.height = boardLength;
        }
        window.addEventListener("resize", resizeCanvas);
        resizeCanvas();
        const init = async () => {
            applyDefaults(UIContext);
            renderInterval = setInterval(render, TIME_BETWEEN_FRAMES);
            // set an interval in multiplayer games to update the latest timestamp connected to the db
            if (chessContext.isMultiplayer){
                timestampInterval = setInterval(async () => {
                    const myColorLabel: string = `${(chessContext.isHosting) ? "host" : "client"}Timestamp`;
                    if (!chessContext.roomCode) throw new Error(`Error sending move in multiplayer game because room code is undefined`);
                    UPDATE(`chess/rooms/${chessContext.roomCode}/playerInfo`, {
                        [myColorLabel]: Date.now()
                    })
                }, 1_000);
            };
            // debug
            // timestampInterval = setInterval(() => {
            //     setMoveHistory(h => [...h, algebraicNotationToMove("e2e4")]);
            // }, 250);
            if (chessContext.isMultiplayer && chessContext.color === Color.BLACK){
                await receiveMove(UIContext);
            }
        }
        init();

        // perft testing
        // if (!chessContext.isMultiplayer){
        //     const t0 = performance.now();
        //     const depth = 2;
        //     const p = perft(depth, turnToMove as Color);
        //     console.log(p);
        //     console.log(`Perft ${p} at depth ${depth}`);
        //     const t1 = performance.now();
        //     const elapsed = t1 - t0;
        //     console.log(`Executed in ${Math.floor(elapsed)} ms`);
        // }

        // clean up on chess board unmount
        return () => {
            game.isOver = true;
            window.removeEventListener("resize", resizeCanvas);
            clearInterval(renderInterval);
            clearInterval(timestampInterval);
        };
    // Set up once per game. UIContext is a new object on every render, so depending on it loops forever
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const actions = useGameActions(UIContext);
    const gameOver = useGameOver(showRestart, gameOverText, setVersion, setSelected);

    const clearVisuals = () => {
        heldPiece.isHolding = false;
        moveHighlights = [];
        moveIndicators = [];
    }
    // Escape asks before leaving a local game
    const [isLeaving, setIsLeaving] = useState<boolean>(false);
    useEffect(() => {
        if (chessContext.isMultiplayer) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            // the dialog already used this press to close itself
            if (event.key !== "Escape" || event.defaultPrevented) return;
            // put down any piece being dragged
            heldPiece.isHolding = false;
            moveIndicators = [];
            setIsLeaving(true);
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);
    // Event listeners for desktop and mobile clicking/dragging
    const getMousePos = (event: React.MouseEvent): {mouseX: number, mouseY: number} => {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error(`Could not get canvas after getMousePos() invokation`);
        const rect = canvas.getBoundingClientRect();
        return {
            mouseX: event.clientX - rect.left,
            mouseY: event.clientY - rect.top,
        }
    }
    const getTouchPos = (event: React.TouchEvent): {touchX: number, touchY: number} => {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error(`Could not get canvas after getTouchPos() invokation`);
        const rect = canvas.getBoundingClientRect();
        const touch = event.touches[0] || event.changedTouches[0];
        return {
            touchX: touch.clientX - rect.left,
            touchY: touch.clientY - rect.top
        }
    }
    /* Desktop/Mouse */
    const handleMouseDown = (event: React.MouseEvent) => {
        const { mouseX, mouseY } = getMousePos(event);
        const file = Math.floor(mouseX / TILE_SIZE);
        const rank = Math.floor(mouseY / TILE_SIZE);
        pickupPiece(getFlippedRank(rank), file, showPromotion, showRestart);
        // Update piece held
        heldPiece.x = mouseX - 0.5 * TILE_SIZE;
        heldPiece.y = mouseY - 0.5 * TILE_SIZE;
    }
    const handleMouseMove = (event: React.MouseEvent) => {
        if (!heldPiece.isHolding) return;
        const { mouseX, mouseY } = getMousePos(event);
        heldPiece.x = mouseX - 0.5 * TILE_SIZE;
        heldPiece.y = mouseY - 0.5 * TILE_SIZE;
    }
    const handleMouseUp = (event: React.MouseEvent) => {
        if (!heldPiece.isHolding) return;
        const { mouseX, mouseY } = getMousePos(event);
        const file = Math.floor(mouseX / TILE_SIZE);
        const rank = Math.floor(mouseY / TILE_SIZE);
        if (!isInBounds(rank, file)) return;
        clearVisuals();
        releasePiece(getFlippedRank(rank), file, UIContext);
    }
    /* Mobile/Touch */
    const handleTouchStart = (event: React.TouchEvent) => {
        const { touchX, touchY } = getTouchPos(event)
        const file = Math.floor(touchX / TILE_SIZE);
        const rank = Math.floor(touchY / TILE_SIZE);
        pickupPiece(getFlippedRank(rank), file, showPromotion, showRestart);
        heldPiece.x = touchX - 0.5 * TILE_SIZE;
        heldPiece.y = touchY - 0.5 * TILE_SIZE;
    }
    const handleTouchMove = (event: React.TouchEvent) => {
        if (!heldPiece.isHolding) return;
        const { touchX, touchY } = getTouchPos(event)
        heldPiece.x = touchX - 0.5 * TILE_SIZE;
        heldPiece.y = touchY - 0.5 * TILE_SIZE;
    }
    const handleTouchEnd = (event: React.TouchEvent) => {
        if (!heldPiece.isHolding) return;
        const { touchX, touchY } = getTouchPos(event)
        const file = Math.floor(touchX / TILE_SIZE);
        const rank = Math.floor(touchY / TILE_SIZE);
        if (!isInBounds(rank, file)) return;
        clearVisuals();
        releasePiece(getFlippedRank(rank), file, UIContext);
    }

    return <>
    {/* Hidden while promoting, since that move is still waiting on a selection */}
    {!chessContext.isMultiplayer && !showPromotion && <BackButton onClick={() => setSelected("SelectGamemode")}/>}
    <div className="flex w-full h-full justify-center items-center">
        {/* Board and move list */}
        <div className="relative flex md:landscape:space-x-8 max-w-screen max-h-full items-center">
            <canvas ref={canvasRef} 
                width="42" 
                height="42"
                className="border-6 sm:border-8 border-amber-950 rounded-xl shadow-2xl"
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                />
            <MobileMoveList moveHistory={moveHistory} gameOver={gameOver} actions={actions}/>
            <MoveList moveHistory={moveHistory} gameOver={gameOver} actions={actions}/>
        </div>
        {/* <!-- Pawn Promotion Selection --> */}
        {showPromotion && <PromotionWindow UIContext={UIContext}/>}
    </div>
    <Dialog open={isLeaving} onOpenChange={setIsLeaving}>
        <DialogContent showCloseButton={false}
            className="w-fit justify-items-center gap-6 2xl:gap-8 rounded-xl border-slate-700 bg-slate-900 p-6 2xl:p-10 text-center font-roboto text-white shadow-2xl sm:max-w-none">
            <LeavePrompt onStay={() => setIsLeaving(false)} onLeave={() => setSelected("SelectGamemode")}/>
        </DialogContent>
    </Dialog>
    </>
}

function LeavePrompt({onStay, onLeave}: {onStay: () => void, onLeave: () => void}){
    const {buttonsRef, highlighted, setHighlighted} = useButtonPair();
    return <>
        <div className="flex flex-col items-center gap-3">
            <DialogTitle className="text-lg leading-snug 2xl:text-2xl font-bold">Are you sure you want to leave?</DialogTitle>
            <DialogDescription className="rounded-lg bg-slate-800 px-2 py-1 text-xs 2xl:text-sm text-slate-400">
                You pressed <kbd className="rounded border border-slate-600 px-1 font-roboto text-slate-200">Esc</kbd>
            </DialogDescription>
        </div>
        <div ref={buttonsRef} className="flex gap-3 2xl:gap-4">
            {[{label: "Stay", onClick: onStay}, {label: "Leave", onClick: onLeave}].map(({label, onClick}, index) => (
                <button key={label} onClick={onClick} onFocus={() => setHighlighted(index)}
                    onMouseEnter={(event) => event.currentTarget.focus()}
                    className={`w-28 2xl:w-40 rounded-xl border bg-slate-900 py-3 2xl:py-4 2xl:text-xl font-bold outline-none transition duration-200 hover:cursor-pointer ${getGlow(highlighted === index)}`}>
                    {label}
                </button>
            ))}
        </div>
    </>
}

type MovePanelProps = {moveHistory: Move[], gameOver: GameOver | null, actions: GameActions | null};
function MoveList({moveHistory, gameOver, actions}: MovePanelProps){
    const latestMoveRef = useRef<HTMLParagraphElement | null>(null);
    const isGameOver = gameOver !== null;
    // keep the latest move in view, including when the result takes some of the list's space
    useEffect(() => {
        latestMoveRef.current?.scrollIntoView({block: "nearest"});
    }, [moveHistory, isGameOver]);

    return <div className="bg-slate-900 w-60 h-full rounded-xl p-4 hidden md:landscape:flex flex-col max-h-[90dvh] space-y-3 border border-slate-700 shadow-2xl">
        <h1 className="font-bold text-lg">Move History</h1>
        {/* One row per turn: number, White's move, Black's move */}
        <div className="grid grid-cols-[2rem_1fr_1fr] items-center gap-y-1 text-sm overflow-y-auto scroll-smooth empty:hidden [scrollbar-width:thin] [scrollbar-color:var(--color-slate-600)_transparent]">
            {moveHistory.map((move, index) => {
                const isLatest = index === moveHistory.length - 1;
                return <Fragment key={index}>
                    {index % 2 === 0 && <p className="text-slate-500">{index / 2 + 1}.</p>}
                    <p ref={isLatest ? latestMoveRef : null} className={`rounded-md px-2 py-1 ${isLatest ? "bg-slate-700 font-bold text-white" : "text-slate-300"}`}>
                        {move.notation}
                    </p>
                </Fragment>
            })}
        </div>
        <div className="w-full flex flex-col gap-3 border-t border-slate-700 pt-3">
            {gameOver ? <GameOverPanel {...gameOver}/> : <>
                <div className="flex items-center justify-between">
                    <p className="text-sm text-slate-400">Turn to move: </p>
                    <div className={`w-5 h-5 shrink-0 rounded-full border-2 border-slate-500 ${(moveHistory.length % 2 === 0) ? "bg-white" : "bg-black"}`}/>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <SeriesScore/>
                    {actions && <GameControls key={moveHistory.length} {...actions}/>}
                </div>
            </>}
        </div>
    </div>
}

/* The last two turns and whose move it is (or the result), for screens too small for MoveList.
   Positioned absolutely so it never moves the board: below it in portrait, beside it in landscape */
function MobileMoveList({moveHistory, gameOver, actions}: MovePanelProps){
    const turns = Array.from({length: Math.ceil(moveHistory.length / 2)}, (_, turn) => moveHistory.slice(2 * turn, 2 * turn + 2));
    const firstShown = Math.max(0, turns.length - 2);
    const isWhiteTurn = moveHistory.length % 2 === 0;

    return <div className="md:landscape:hidden absolute top-full left-0 mt-3 w-full flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm
        landscape:top-0 landscape:left-full landscape:mt-0 landscape:ml-3 landscape:w-max landscape:min-w-28 landscape:max-w-[calc((100vw-100vh)/2-0.5rem)] landscape:px-2 landscape:text-xs landscape:flex-col-reverse landscape:items-start">
        {gameOver ? <GameOverPanel {...gameOver}/> : <>
        <div className="text-slate-300">
            <SeriesScore isShort/>
            {firstShown > 0 && <p className="text-slate-500">...</p>}
            {turns.slice(firstShown).map((turn, i) => (
                <p key={firstShown + i}>
                    <span className="text-slate-500">{firstShown + i + 1}.</span>
                    {turn.map((move, j) => (
                        <Fragment key={j}> <span className={(move === moveHistory.at(-1)) ? "font-bold text-white" : ""}>{move.notation}</span></Fragment>
                    ))}
                </p>
            ))}
        </div>
        <div className="flex flex-col items-end gap-2 landscape:items-start">
            <div className="flex shrink-0 items-center gap-2 font-bold">
                <div className={`w-4 h-4 shrink-0 rounded-full border-2 border-slate-500 ${isWhiteTurn ? "bg-white" : "bg-black"}`}/>
                {isWhiteTurn ? "White" : "Black"} to move
            </div>
            {actions && <GameControls key={moveHistory.length} {...actions}/>}
        </div>
        </>}
    </div>
}

/* Wins and draws across rematches, shown once a game has finished */
function SeriesScore({isShort = false}: {isShort?: boolean}){
    const [first, second] = series.map(score => `${Math.floor(score) || (score % 1 ? "" : 0)}${score % 1 ? "½" : ""}`);
    if (series[0] + series[1] === 0) return null;
    const [firstName, secondName] = chessContext.isMultiplayer ? ["You", "Opponent"] : ["White", "Black"];
    return <p className="whitespace-nowrap text-xs text-slate-400">
        {firstName} <span className="text-sm font-bold text-white">{first} – {second}</span>{!isShort && ` ${secondName}`}
    </p>
}

type GameActions = {
    resignLabel: string,
    drawOffer: "sent" | "received" | null,
    resign: () => void,
    draw: () => void,  // offers a draw online, or accepts one that was offered
    declineDraw: () => void
}
type GameResult = {reason: "resignation" | "agreement", winner?: string};

/* Resigning and agreeing to a draw. Null when neither is possible */
function useGameActions(UIContext: UIContext): GameActions | null {
    const [drawOffer, setDrawOffer] = useState<string | null>(null);

    // follow the opponent's draw offers and either player ending the game
    useEffect(() => {
        if (!chessContext.isMultiplayer) return;
        const thisGame = game;
        const stopOffers = Subscribe<string>(`${getGamePath()}/drawOffer`, offer => {
            thisGame.drawOffer = offer;
            setDrawOffer(offer);
        });
        const stopResult = Subscribe<GameResult>(`${getGamePath()}/result`, result => {
            if (result && !thisGame.isOver) applyResult(result, UIContext);
        });
        return () => {
            stopOffers();
            stopResult();
        }
    // Set up once per game, like the board
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (UIContext.showRestart || UIContext.showPromotion) return null;
    if (!chessContext.isMultiplayer) return {
        resignLabel: `${turnToMove === Color.WHITE ? "White" : "Black"} resigns?`,
        drawOffer: null,
        resign: () => applyResult({reason: "resignation", winner: getColorName(-turnToMove)}, UIContext),
        draw: () => applyResult({reason: "agreement"}, UIContext),
        declineDraw: () => {}
    }
    const myColor = getColorName(chessContext.color);
    const isReceived = drawOffer !== null && drawOffer !== myColor;
    // the result comes back through the subscription above, on both sides
    const publishResult = (result: GameResult) => SetOnce(`${getGamePath()}/result`, result);
    return {
        resignLabel: "Resign?",
        drawOffer: isReceived ? "received" : (drawOffer ? "sent" : null),
        resign: () => publishResult({reason: "resignation", winner: getColorName(-chessContext.color)}),
        draw: () => isReceived ? publishResult({reason: "agreement"}) : SetOnce(`${getGamePath()}/drawOffer`, myColor),
        declineDraw: () => REMOVE(`${getGamePath()}/drawOffer`)
    }
}

function applyResult({reason, winner}: GameResult, UIContext: UIContext){
    if (reason === "agreement") endGame("Draw by agreement", null, UIContext);
    else if (winner === "white") endGame("White wins by resignation", Color.WHITE, UIContext);
    else endGame("Black wins by resignation", Color.BLACK, UIContext);
}

/* Remounted after every move, which cancels an unanswered confirmation */
function GameControls({resignLabel, drawOffer, resign, draw, declineDraw}: GameActions){
    const [confirming, setConfirming] = useState<"resign" | "draw" | null>(null);
    if (drawOffer === "received") return <ControlPrompt text="Draw offered" yes="Accept" no="Decline" onYes={draw} onNo={declineDraw}/>;
    if (confirming) return <ControlPrompt text={confirming === "resign" ? resignLabel : "Agree to a draw?"} yes="Yes" no="No"
        onYes={confirming === "resign" ? resign : draw} onNo={() => setConfirming(null)}/>;
    return <div className="ml-auto flex items-center gap-2 landscape:max-md:ml-0">
        {drawOffer === "sent"
            ? <p className="text-xs text-slate-400">Draw offered</p>
            : <IconButton label={chessContext.isMultiplayer ? "Offer draw" : "Draw"} tooltipPosition="bottom-full mb-1"
                // both local players share the screen, so make sure they both agree
                onClick={() => chessContext.isMultiplayer ? draw() : setConfirming("draw")}>
                <Handshake size={16}/>
            </IconButton>}
        <IconButton label="Resign" onClick={() => setConfirming("resign")} tooltipPosition="bottom-full mb-1">
            <Flag size={16}/>
        </IconButton>
    </div>
}

type ControlPromptProps = {text: string, yes: string, no: string, onYes: () => void, onNo: () => void};
function ControlPrompt({text, yes, no, onYes, onNo}: ControlPromptProps){
    return <div className="flex flex-wrap items-center justify-end gap-2 text-xs font-bold landscape:justify-start">
        <p role="status">{text}</p>
        <div className="flex gap-2">
            <button onClick={onYes} className="rounded-lg bg-white px-2 py-1.5 text-slate-900 hover:cursor-pointer hover:bg-slate-200">{yes}</button>
            <button onClick={onNo} className="rounded-lg border border-slate-600 px-2 py-1.5 text-slate-300 hover:cursor-pointer hover:bg-slate-800">{no}</button>
        </div>
    </div>
}

type GameOver = {
    result: string,
    buttonLabel: string,
    isWaiting: boolean,
    playAgain: () => void,
    leave?: () => void  // online only, since local games have the back button
}
/* The finished game's result and how to start the next one, or null while the game is still going.
   Online games restart once both players have offered a rematch */
function useGameOver(isOver: boolean, result: string, setVersion: Setter<number>, setSelected: Setter<PageKey>): GameOver | null {
    const [rematch, setRematch] = useState<boolean>(false);
    const [opponentRematch, setOpponentRematch] = useState<boolean>(false);
    const [opponentLeft, setOpponentLeft] = useState<boolean>(false);

    // listen for the opponent offering a rematch or leaving
    useEffect(() => {
        if (!isOver || !chessContext.isMultiplayer) return;
        let hasLeft = false;
        WaitFor(`${getGamePath()}/rematch/${getSide(!chessContext.isHosting)}`).then(() => {
            if (!hasLeft) setOpponentRematch(true);
        });
        WaitFor(`${getRoomPath()}/left/${getSide(!chessContext.isHosting)}`).then(() => {
            if (!hasLeft) setOpponentLeft(true);
        });
        return () => { hasLeft = true; };
    }, [isOver]);

    // both players agreed, so switch colors and start
    useEffect(() => {
        if (!rematch || !opponentRematch) return;
        gameNumber += 1;
        chessContext = {
            ...chessContext,
            color: (chessContext.color === Color.WHITE ? Color.BLACK : Color.WHITE)
        }
        setVersion(v => v + 1);
    }, [rematch, opponentRematch, setVersion]);

    if (!isOver) return null;
    if (!chessContext.isMultiplayer) return {
        result,
        buttonLabel: "Play again",
        isWaiting: false,
        playAgain: () => {
            chessContext = {...chessContext, color: Color.WHITE};
            setVersion(v => v + 1);
        }
    }
    return {
        result,
        buttonLabel: opponentLeft ? "Opponent left" : rematch ? "Rematch offered" : opponentRematch ? "Accept rematch" : "Offer rematch",
        isWaiting: rematch || opponentLeft,
        playAgain: () => {
            setRematch(true);
            UPDATE(`${getGamePath()}/rematch`, {[getSide(chessContext.isHosting)]: 1});
        },
        leave: () => {
            // withdraw any rematch offer and let the opponent know
            const side = getSide(chessContext.isHosting);
            UPDATE(getRoomPath(), {
                [`games/${gameNumber}/rematch/${side}`]: null,
                [`left/${side}`]: 1
            });
            setSelected("SelectGamemode");
        }
    }
}

function getSide(isHost: boolean){
    return isHost ? "host" : "client";
}
function getColorName(color: number){
    return color === Color.WHITE ? "white" : "black";
}
function getRoomPath(){
    return `chess/rooms/${chessContext.roomCode}`;
}
function getGamePath(){
    return `${getRoomPath()}/games/${gameNumber}`;
}

/* Sits inside the move panel so the final position stays in full view */
function GameOverPanel({result, buttonLabel, isWaiting, playAgain, leave}: GameOver){
    return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
        className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-2 landscape:flex-col landscape:items-stretch">
        <div className="landscape:text-center">
            <p role="status" className="text-base font-bold text-white">{result}</p>
            <SeriesScore/>
        </div>
        <button onClick={playAgain} disabled={isWaiting}
            className="shrink-0 rounded-lg bg-white px-4 py-2 text-sm font-bold text-slate-900 transition-colors enabled:hover:cursor-pointer enabled:hover:bg-slate-200 disabled:opacity-50">
            {buttonLabel}
        </button>
        {leave && <button onClick={leave}
            className="shrink-0 rounded-lg border border-slate-600 px-4 py-2 text-sm font-bold text-slate-300 transition-colors hover:cursor-pointer hover:bg-slate-800">
            Leave
        </button>}
    </motion.div>
}

function PromotionWindow({UIContext}: {UIContext: UIContext}){
    return <>
    <div className="flex absolute flex-row justify-around items-center z-20
        bg-opacity-70 bg-slate-600 w-full sm:w-1/2 h-[20%] top-[40%] left-0 sm:left-1/4 rounded-3xl border-black border-8">
        <PromotionOption filename="whiteQueen" promotionPiece={Piece.WHITE_QUEEN} UIContext={UIContext}/>
        <PromotionOption filename="whiteRook" promotionPiece={Piece.WHITE_ROOK} UIContext={UIContext}/>
        <PromotionOption filename="whiteBishop" promotionPiece={Piece.WHITE_BISHOP} UIContext={UIContext}/>
        <PromotionOption filename="blackKnight" promotionPiece={Piece.WHITE_KNIGHT} UIContext={UIContext}/>
    </div>
    </>
}

function PromotionOption({filename, promotionPiece, UIContext}: {filename: string, promotionPiece: number, UIContext: UIContext}){
    const promote = (): void => {
        promotionSelection = promotionPiece;
        UIContext.setShowPromotion(false);
    }
    return <>
        <img onClick={promote} 
        src={`/chess/${filename}.png`}
        alt={filename}
        draggable={false}
        className="bg-slate-200 rounded-2xl w-1/5 aspect-square hover:scale-102 shadow-2xl invert"/>
    </>
}

function pickupPiece(rank: number, file: number, showPromotion: boolean, showRestart: boolean) {
    if (showPromotion || showRestart || game.isOver) return;
    // clear a premove if you click either its starting or ending square
    if (premove && (
        (premove.fromRank === rank && premove.fromFile === file) ||
        (premove.toRank === rank && premove.toFile === file))){
        premove = null;
        return;
    }
    // Get the piece clicked
    const pieceClicked = board[rank][file];
    if (pieceClicked === Piece.EMPTY) return;
    if ((!chessContext.isMultiplayer && Math.sign(pieceClicked) !== Math.sign(turnToMove))||
        (chessContext.isMultiplayer && Math.sign(pieceClicked) !== Math.sign(chessContext.color))) return;
    // Record the piece being picked up
    heldPiece.isHolding = true;
    heldPiece.rank = rank;
    heldPiece.file = file;
    // Store move indicators
    moveIndicators = [];
    moveIndicators.push(...getPlayableMoves(rank, file));
}

async function releasePiece(rank: number, file: number, UIContext: UIContext){
    const move = new Move(heldPiece.rank, heldPiece.file, rank, file);
    if (!isPlayableMove(move)) return;
    // store a premove
    if (isPremoving()){
        premove = move;
        heldPiece.isHolding = false;
        return;
    }
    const gameOver = await playMove(move, UIContext);
    // receive and play the opponent's move (multiplayer)
    if (chessContext.isMultiplayer){
        await sendMove(move);
        if (!gameOver) await receiveMove(UIContext);
    } 
    // Local (the board stays put once the game is over)
    else if (!gameOver) {
        chessContext.color *= -1;
    }
}

/* Plays a move and returns whether it ended the game */
async function playMove(move: Move, UIContext: UIContext): Promise<boolean> {
    const thisGame = game;
    const isIrreversible = Math.abs(move.piece) === Piece.WHITE_PAWN || move.capturedPiece !== Piece.EMPTY;
    // must come first, since it depends on the position before the move
    move.notation = getNotation(move);
    move.play(setCastlingRights, setEnPassant);
    turnToMove *= -1;
    // Store the move highlight
    moveHighlights.push(move);
    /* Promote pawns to another piece of the user's choosing */
    if (Math.abs(move.piece) === Piece.WHITE_PAWN && (move.toRank == 0 || move.toRank == 7)) {
        // Turn on the promotion window and wait for a selection
        if (Math.sign(move.piece) === chessContext.color) {
            UIContext.setShowPromotion(true);
            await new Promise<void>((resolve) => {
                const check = setInterval(() => {
                    // Wait for a promotion piece to be selected, closing the promotion window
                    if (thisGame.isOver || (!UIContext.showPromotion && promotionSelection !== null && promotionSelection !== undefined)) {
                        clearInterval(check);
                        resolve();
                    }
                }, 50);
            });
        };
        // the opponent resigned in the meantime
        if (thisGame.isOver) return true;
        if (!promotionSelection) throw new Error(`Pawn reached promotion square without a promotionSelection`);
        // Apply the promotion by changing the pawn's piece type
        const promoPiece = Math.sign(move.piece) * promotionSelection;
        board[move.toRank][move.toFile] = promoPiece;
        move.piece = promoPiece;
        move.notation += `=${PIECE_LETTERS[promotionSelection]}`;
    }
    heldPiece.isHolding = false;
    thisGame.halfMoveClock = isIrreversible ? 0 : thisGame.halfMoveClock + 1;
    const ending = getEnding();
    if (isChecked(turnToMove)) move.notation += ending?.winner ? "#" : "+";
    // Record the move
    UIContext.setMoveHistory(hist => [...hist, move]);
    /* The move played ended the game */
    if (ending) endGame(ending.text, ending.winner, UIContext);
    return thisGame.isOver;
}

/* Chess Implementation Functions */
function endGame(text: string, winner: Color | null, UIContext: UIContext) {
    // the first result stands
    if (game.isOver) return;
    game.isOver = true;
    heldPiece.isHolding = false;
    moveIndicators = [];
    premove = null;
    // Add to the series score
    const firstPlayer = chessContext.isMultiplayer ? chessContext.color : Color.WHITE;
    if (winner === null) series = [series[0] + 0.5, series[1] + 0.5];
    else if (winner === firstPlayer) series = [series[0] + 1, series[1]];
    else series = [series[0], series[1] + 1];
    UIContext.setShowPromotion(false);
    UIContext.setGameOverText(text);
    UIContext.setShowRestart(true);
}

/* Checks whether the position on the board ends the game. Call once per move, since it counts repetitions */
function getEnding(): {text: string, winner: Color | null} | null {
    const repetitions = countPosition();
    // Only the player to move can be out of moves
    if (getAllLegalMoves(turnToMove).length === 0) {
        if (!isChecked(turnToMove)) return {text: "Draw by stalemate", winner: null};
        return turnToMove === Color.WHITE
            ? {text: "Black wins by checkmate", winner: Color.BLACK}
            : {text: "White wins by checkmate", winner: Color.WHITE};
    }
    if (isInsufficientMaterial()) return {text: "Draw by insufficient material", winner: null};
    if (repetitions >= 3) return {text: "Draw by repetition", winner: null};
    // 50 moves by each player
    if (game.halfMoveClock >= 100) return {text: "Draw by the 50-move rule", winner: null};
    return null;
}

/* Records the current position and returns how many times it has come up this game */
function countPosition(): number {
    // en passant only makes a position different if it can actually be played
    const canEnPassant = getAllLegalMoves(turnToMove).some(move => move.isEnPassant);
    const position = [board, turnToMove, castlingRights, canEnPassant ? enPassant : 0].join("|");
    const count = (game.positionCounts.get(position) ?? 0) + 1;
    game.positionCounts.set(position, count);
    return count;
}

/* Neither player could checkmate, even with the opponent's help */
function isInsufficientMaterial(): boolean {
    const pieces = board.flatMap((row, rank) => row.map((piece, file) => ({type: Math.abs(piece), squareColor: (rank + file) % 2})))
        .filter(({type}) => type !== Piece.EMPTY && type !== Piece.WHITE_KING);
    if (pieces.length === 0) return true;
    if (pieces.length === 1 && pieces[0].type === Piece.WHITE_KNIGHT) return true;
    // any number of bishops, as long as they're all on the same color squares
    return pieces.every(({type, squareColor}) => type === Piece.WHITE_BISHOP && squareColor === pieces[0].squareColor);
}

function getAllLegalMoves(color: number): Move[] {
    return board.flatMap((row, rank) => row.flatMap((piece, file) => Math.sign(piece) === color ? getLegalMoves(rank, file) : []));
}

function isPremoving() {
    return turnToMove !== chessContext.color;
}

/* Premoves skip the legality check, since the opponent's move will change the position.
   They get checked once it's time to play them */
function getPlayableMoves(fromRank: number, fromFile: number) {
    return isPremoving() ? getPseudoLegalMoves(fromRank, fromFile, true) : getLegalMoves(fromRank, fromFile);
}

function isPlayableMove(move: Move) {
    // Check that a playable move exists that ends in the same square
    return getPlayableMoves(move.fromRank, move.fromFile)
        .some(({toRank, toFile}) => move.toRank === toRank && move.toFile === toFile);
}

/* PERFT TESTING */
// function perft(depth: number, colorToMove: Color) {
//     const moveList = getAllLegalMoves(colorToMove);
//     if (depth === 1) return {
//         nodes: moveList.length,
//         captures: moveList.filter(move => move.isCapture).length,
//         enpassants: moveList.filter(move => move.isEnPassant).length,
//         castles: moveList.filter(move => move.isCastle).length
//     }
//     let nodes = 0;
//     let captures = 0;
//     let enpassants = 0;
//     let castles = 0;
//     for (const move of moveList){
//         move.play(setCastlingRights, setEnPassant);
//         const recurse = perft(depth-1, (colorToMove === Color.WHITE) ? Color.BLACK : Color.WHITE);
//         if (move.isCapture) captures += 1;
//         if (move.isEnPassant) enpassants += 1;
//         if (move.isCastle) castles += 1;
//         nodes += recurse.nodes;
//         captures += recurse.captures;
//         enpassants += recurse.enpassants;
//         castles += recurse.castles;
//         move.undo(setCastlingRights, setEnPassant);
//     }
//     return {
//         nodes,captures,enpassants,castles
//     }
// }

function getLegalMoves(fromRank: number, fromFile: number) {
    // Get the set of all moves possible for a piece at a given rank and file
    const legalMoves = [];
    /* Remove moves that put the king in check */
    const piece = board[fromRank][fromFile];
    for (const move of getPseudoLegalMoves(fromRank, fromFile)) {
        // Temporary play the move
        move.play(setCastlingRights, setEnPassant);
        /* Check all legal moves available to the opponent to see if any capture the king */
        if (!isChecked(Math.sign(piece))) legalMoves.push(move);
        // Undo the move
        move.undo(setCastlingRights, setEnPassant);
    }
    return legalMoves;
}

/* Premoves may also land on the player's own pieces, to recapture if the opponent takes them */
function getPseudoLegalMoves(fromRank: number, fromFile: number, isPremove = false) {
    // Get the set of all moves of a piece at a given rank and file
    const piece = board[fromRank][fromFile];
    const color = Math.sign(piece);
    const allMoves: Move[] = [];
    if (piece === Piece.EMPTY) return allMoves;
    /* Bishops, Rooks, and Queens have the same sliding-move behavior */
    if (Math.abs(piece) === Piece.WHITE_BISHOP ||
        Math.abs(piece) === Piece.WHITE_ROOK ||
        Math.abs(piece) === Piece.WHITE_QUEEN) {
        allMoves.push(...getSlidingMoves(fromRank, fromFile, isPremove));
    }
    /* Knights and kings don't slide, but move adjacently */
    if (Math.abs(piece) === Piece.WHITE_KNIGHT ||
        Math.abs(piece) === Piece.WHITE_KING) {
        allMoves.push(...getAdjacentMoves(fromRank, fromFile, isPremove));
    }
    /* Pawns have more complicated moves */
    if (Math.abs(piece) === Piece.WHITE_PAWN) {
        const forward = (color === Color.WHITE) ? -1 : 1;
        const startRank = (color === Color.WHITE) ? 6 : 1;
        // Move forward 1
        if (isInBounds(fromRank+forward, fromFile) && board[fromRank + forward][fromFile] == Piece.EMPTY) {
            allMoves.push(new Move(fromRank, fromFile, fromRank + forward, fromFile));
        }
        // Move forward 2
        if (fromRank === startRank &&
            board[fromRank + forward][fromFile] === Piece.EMPTY &&
            board[fromRank + 2 * forward][fromFile] === Piece.EMPTY) {
            allMoves.push(new Move(fromRank, fromFile, fromRank + 2 * forward, fromFile));
        }
        // Captures
        for (const df of [-1, 1]) {
            if (!isInBounds(fromRank + forward, fromFile + df)) continue;
            // opponent piece diagonal = capture move
            if (isPremove || Math.sign(board[fromRank + forward][fromFile + df]) === -color) {
                allMoves.push(new Move(fromRank, fromFile, fromRank + forward, fromFile + df));
                continue;
            }
            // en passant
            if (color === Color.WHITE &&
                fromRank === 3 &&
                board[fromRank][fromFile+df] === Piece.BLACK_PAWN &&
                (enPassant & 1 << 15-(fromFile+df))){
                allMoves.push(new Move(fromRank, fromFile, fromRank + forward, fromFile + df))
            } else if (color === Color.BLACK &&
                fromRank === 4 &&
                board[fromRank][fromFile+df] === Piece.WHITE_PAWN &&
                (enPassant & 1 << 7-(fromFile+df))){
                allMoves.push(new Move(fromRank, fromFile, fromRank + forward, fromFile + df))
            }
        }
    }
    /* Castling Moves */
    if (piece === Piece.WHITE_KING) {
        // White Kingside Castling (O-O)
        if ((castlingRights & 0b1000) && board[7][7] === Piece.WHITE_ROOK && canCastle(Color.WHITE, [[7, 4], [7, 5], [7, 6]], [[7, 5], [7, 6]])){
            allMoves.push(new Move(fromRank, fromFile, 7, 6));
        }
        // White Queenside Castling (O-O-O)
        if ((castlingRights & 0b0100) && board[7][0] === Piece.WHITE_ROOK && canCastle(Color.WHITE, [[7, 2], [7, 3], [7, 4]], [[7, 1], [7, 2], [7, 3]])){
            allMoves.push(new Move(fromRank, fromFile, 7, 2));
        }
    }
    if (piece === Piece.BLACK_KING){
        // Black Kingside Castling (O-O)
        if ((castlingRights & 0b0010) && board[0][7] === Piece.BLACK_ROOK && canCastle(Color.BLACK, [[0, 4], [0, 5], [0, 6]], [[0, 5], [0, 6]])){
            allMoves.push(new Move(fromRank, fromFile, 0, 6));
        }
        // Black Queenside Castling (O-O-O)
        if ((castlingRights & 0b0001) && board[0][0] === Piece.BLACK_ROOK && canCastle(Color.BLACK, [[0, 2], [0, 3], [0, 4]], [[0, 1], [0, 2], [0, 3]])){
            allMoves.push(new Move(fromRank, fromFile, 0, 2));
        }
    }
    return allMoves;
}

function getSlidingMoves(fromRank: number, fromFile: number, isPremove: boolean) {
    const slidingMoves = [];
    const piece = board[fromRank][fromFile];
    for (const [dr, df] of pieceMovements[Math.abs(piece)] as Array<[number, number]>) {
        let newRank = fromRank + dr;
        let newFile = fromFile + df;
        while (
            isInBounds(newRank, newFile) &&
            (isPremove || Math.sign(board[newRank][newFile]) !== Math.sign(piece))
        ) {
            // Move to empty square
            slidingMoves.push(new Move(fromRank, fromFile, newRank, newFile));
            // Blocked by a piece
            if (board[newRank][newFile] != Piece.EMPTY) break;
            // Check the next move
            newRank += dr;
            newFile += df;
        }
    }
    return slidingMoves;
}

function getAdjacentMoves(fromRank: number, fromFile: number, isPremove: boolean) {
    const adjacentMoves = [];
    const piece = board[fromRank][fromFile];
    // Adjacent king moves
    for (const [dr, df] of pieceMovements[Math.abs(piece)] as Array<[number, number]>){
        const newRank = fromRank + dr;
        const newFile = fromFile + df;
        if (
            isInBounds(newRank, newFile) &&
            (isPremove || Math.sign(board[newRank][newFile]) != Math.sign(piece))
        ) {
            adjacentMoves.push(new Move(fromRank, fromFile, newRank, newFile));
        }
    }
    return adjacentMoves;
}

function canCastle(color: number, attackedSquares: Array<[number, number]>, emptySquares: Array<[number, number]>) {
    for (const [r, f] of attackedSquares) {
        if (isAttacked(r, f, color, true)) return false;
    }
    for (const [r, f] of emptySquares) {
        if (board[r][f] != Piece.EMPTY) return false;
    }
    return true;
}

function isChecked(color: number){
    const kingPos = findPiece(color * Piece.WHITE_KING);
    return isAttacked(kingPos[0], kingPos[1], color);
}

function isAttacked(rank: number, file: number, color: number, castleCheck = false) {
    const attackedSquares = Array.from({ length: 8 }, () => Array(8).fill(false));
    for (let rank=0; rank <= 7; rank++){
        for (let file=0; file <= 7; file++){
            const piece = board[rank][file];
            // Ignore castling moves in response to castling to avoid infinite recursion
            if (castleCheck && Math.abs(piece) === Piece.WHITE_KING) continue;
            if (Math.sign(piece) !== color){
                const opponentMoves = getPseudoLegalMoves(rank, file);
                for (const move of opponentMoves){
                    attackedSquares[move.toRank][move.toFile] = true;
                }
            }
        }
    }
    return attackedSquares[rank][file];
}

function findPiece(piece: number) {
    for (let searchRank = 0; searchRank <= 7; searchRank++) {
        for (let searchFile = 0; searchFile <= 7; searchFile++) {
            if (board[searchRank][searchFile] === piece) {
                return [searchRank, searchFile];
            }
        }
    }
    return [];
}

/* Database Communication */
async function sendMove(move: Move){
    if (!chessContext.roomCode) throw new Error('Error sending move, room code is null');
    // Update the move to the DB
    const moveLabel = moveToAlgebraicNotation(move);
    await UPDATE(getGamePath(), {
        // moving on turns down a draw offer
        ...(game.drawOffer === getColorName(-chessContext.color) && {drawOffer: null}),
        [`moves/${moveNumber}`]: {
            playedBy: (chessContext.color === 1) ? "white" : "black",
            move: `${moveLabel}`,
            promotionSelection: promotionSelection ?? null,
        }
    });
    moveNumber += 1;
    // clear promotion cache after sending
    promotionSelection = null;
}

async function receiveMove(UIContext: UIContext) {
    const thisGame = game;
    promotionSelection = null;
    // Wait to receive the opponent's response
    const opponentMovePath = `${getGamePath()}/moves/${moveNumber}`;
    const received = await WaitFor(opponentMovePath) as {
        playedBy: string,
        move: string,
        promotionSelection: number | null,
    };
    if (thisGame.isOver) return;
    const receivedMove: Move = algebraicNotationToMove(received.move);
    promotionSelection = received.promotionSelection;
    // Play the move on the board
    if (await playMove(receivedMove, UIContext)) return;
    promotionSelection = null;
    moveNumber += 1;
    // Automatically respond with the premove, if one exists
    if (premove){
        // rebuild the move, since the opponent may have changed what's on either square
        const move = new Move(premove.fromRank, premove.fromFile, premove.toRank, premove.toFile);
        premove = null;
        // make sure the piece wasn't captured and the move is legal
        if (Math.sign(move.piece) !== chessContext.color || !isPlayableMove(move)) return;
        const gameOver = await playMove(move, UIContext);
        await sendMove(move);
        if (!gameOver) await receiveMove(UIContext);
    }
}

/* Board Utilities */
function loadFEN(fen: string, UIContext: UIContext){
    const fields = fen.trim().split(" ");
    if (fields.length !== 4 && fields.length !== 6) throw new Error(`Illegal argument content in FEN string. Must have 4 or 6 fields.`);
    // 1. placement
    const placements = fields[0];
    const ranks = placements.trim().split("/");
    if (ranks.length !== 8) throw new Error(`FEN notation expects 8 ranks, given ${ranks.length}`);
    for (let rank = 0; rank < 8; rank++){
        let file = 0;
        for (const pieceChar of ranks[rank]){
            if (/^\d$/.test(pieceChar)){
                file += +pieceChar;
                continue;
            }
            let piece = 42;
            switch (pieceChar) {
                case "P":
                    piece = Piece.WHITE_PAWN;
                    break;
                case "p":
                    piece = Piece.BLACK_PAWN;
                    break;
                case "N":
                    piece = Piece.WHITE_KNIGHT;
                    break;
                case "n":
                    piece = Piece.BLACK_KNIGHT;
                    break;
                case "B":
                    piece = Piece.WHITE_BISHOP;
                    break;
                case "b":
                    piece = Piece.BLACK_BISHOP;
                    break;
                case "R":
                    piece = Piece.WHITE_ROOK;
                    break;
                case "r":
                    piece = Piece.BLACK_ROOK;
                    break;
                case "Q":
                    piece = Piece.WHITE_QUEEN;
                    break;
                case "q":
                    piece = Piece.BLACK_QUEEN;
                    break;
                case "K":
                    piece = Piece.WHITE_KING;
                    break;
                case "k":
                    piece = Piece.BLACK_KING;
                    break;
                default:
                    throw new Error(`Invalid piece notation: ${pieceChar} in FEN string`);
            }
            board[rank][file] = piece;
            file += 1;
        }
    }
    // 2. active
    turnToMove = (fields[1].toLowerCase() === "w") ? Color.WHITE : Color.BLACK;
    if (!chessContext.isMultiplayer) chessContext.color = turnToMove as Color;
    // 3. castling availability
    setCastlingRights(0b0000);
    for (const castlingRight of fields[2]){
        switch (castlingRight){
            case "K":  // white kingside
                setCastlingRights(castlingRights | 0b1000);
                break;
            case "Q":  // white queenside
                setCastlingRights(castlingRights | 0b0100);
                break;
            case "k":  // black kingside
                setCastlingRights(castlingRights | 0b0010);
                break; 
            case "q":  // black queenside
                setCastlingRights(castlingRights | 0b0001);
                break;
            case "-":  // no castling rights
                break; 
        }
    }
    // 4. en passant target square
    const targetSquare = fields[3];
    setEnPassant(0b0000_0000_0000_0000);
    if (targetSquare !== "-"){
        const rank = +fields[3].charAt(1);
        const file = 7 - (fields[3].charCodeAt(0) - 'a'.charCodeAt(0));
        if (rank === 3){
            setEnPassant(1 << file);
        } else if (rank === 6){
            setEnPassant(1 << (8 + file));
        } else{
            throw new Error(`Invalid FEN string: invalid en passant target square rank: ${rank}`);
        }
    }
    if (fields.length === 4) return;
    // 5. half-move clock (counter since a pawn advance or piece captured)
    game.halfMoveClock = +fields[4] || 0;
    // 6. fullmove number 
    const fullmoves = +fields[5];
    if (Number.isNaN(fullmoves) || fullmoves < 1) throw new Error(`Invalid full-move number, ${fullmoves}, must be at least 1.`);
    // pad some nondescript moves to the move history according to the fullmove field
    const nondescriptMoves = [];
    for (let index=0; index<fullmoves-1; index++){
        nondescriptMoves.push(new Move(7, 4, 7, 4));
    }
    UIContext.setMoveHistory(nondescriptMoves);
}

/**
 * Loads a FEN string of the default board state.
 * Requires setMoveHistory to account for the full-move number field of FEN strings.
 * @param setMoveHistory setter for the reactive move history
 */
function resetBoard(UIContext: UIContext) {
    setBoard(Array.from({ length: 8 }, () => Array(8).fill(0)));
    // default initial
    const fen = `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1`;
    // kiwipete
    // const fen = `r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -`
    // one-move checkmate
    // const fen = `rnrrkbnr/pPpp1ppp/8/4p2Q/2B1P3/8/PPPP1PPP/RRRRKBNR w KQkq - 3 3`;
    loadFEN(fen, UIContext);
}

function isInBounds(rank: number, file: number) {
    return rank >= 0 && rank <= 7 && file >= 0 && file <= 7;
}

function getFlippedRank(rank: number) {
    return chessContext.color === Color.WHITE ? rank : 7 - rank;
}

function getAlgebraicNotation(rank: number, file: number): string{
    return `${String.fromCharCode('a'.charCodeAt(0) + file)}${8 - rank}`;
}

// Indexed by the absolute value of a Piece; pawns have no letter
const PIECE_LETTERS = ["", "", "N", "B", "R", "Q", "K"];

/**
 * Standard algebraic notation for a move that has not been played yet.
 * Promotions, checks, and checkmates are appended by playMove.
 */
function getNotation({fromRank, fromFile, toRank, toFile}: Move): string {
    const piece = board[fromRank][fromFile];
    const pieceType = Math.abs(piece);
    const [file, rank] = getAlgebraicNotation(fromRank, fromFile);
    const target = getAlgebraicNotation(toRank, toFile);
    if (pieceType === Piece.WHITE_PAWN) return (fromFile === toFile) ? target : `${file}x${target}`;
    if (pieceType === Piece.WHITE_KING && Math.abs(toFile - fromFile) === 2) return (toFile > fromFile) ? "O-O" : "O-O-O";
    // Find identical pieces that could also move to the target square
    const rivals: Move[] = [];
    for (let r = 0; r <= 7; r++){
        for (let f = 0; f <= 7; f++){
            if (board[r][f] !== piece || (r === fromRank && f === fromFile)) continue;
            rivals.push(...getLegalMoves(r, f).filter(move => move.toRank === toRank && move.toFile === toFile));
        }
    }
    // Tell them apart by file if possible, then by rank, then by both
    let origin = "";
    if (rivals.length > 0){
        if (rivals.every(rival => rival.fromFile !== fromFile)) origin = file;
        else if (rivals.every(rival => rival.fromRank !== fromRank)) origin = rank;
        else origin = file + rank;
    }
    const capture = (board[toRank][toFile] !== Piece.EMPTY) ? "x" : "";
    return PIECE_LETTERS[pieceType] + origin + capture + target;
}

function moveToAlgebraicNotation(move: Move): string {
    const fromAlgNotation = getAlgebraicNotation(move.fromRank, move.fromFile);
    const toAlgNotation = getAlgebraicNotation(move.toRank, move.toFile)
    return `${fromAlgNotation}${toAlgNotation}`;
}

function algebraicNotationToMove(algNotation: string): Move {
    if (algNotation.length !== 4) throw new Error(`Error decoding an illegal algebraic notation move, ${algNotation}, into a move object`);
    const fromRank = 8 - +algNotation[1];
    const fromFile = algNotation.charCodeAt(0) - 'a'.charCodeAt(0);
    const toRank = 8 - +algNotation[3];
    const toFile = algNotation.charCodeAt(2) - 'a'.charCodeAt(0);
    return new Move(fromRank, fromFile, toRank, toFile);
}

/* Rendering */
function render() {
    if (!ctx) throw new Error(`Couldn't find the canvas ctx on render() invokation`);
    // Render the squares
    let isWhite: boolean = (chessContext.color == Color.WHITE);
    for (let rank = 0; rank <= 7; rank++) {
        isWhite = !isWhite;
        for (let file = 0; file <= 7; file++) {
            // Render the square
            ctx.fillStyle = isWhite ? LIGHT_SQUARE_COLOR : DARK_SQUARE_COLOR;
            const x =  file * TILE_SIZE;
            const y = getFlippedRank(rank) * TILE_SIZE;
            ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
            isWhite = !isWhite;
        }
    }
    // Render move highlights
    for (const move of moveHighlights){
        // Highlight Color
        ctx.fillStyle = (Math.sign(move.piece) == Color.WHITE) ? LIGHT_HIGHLIGHT_COLOR : DARK_HIGHLIGHT_COLOR;
        // Previous tile
        ctx.fillRect(
            move.fromFile * TILE_SIZE,
            getFlippedRank(move.fromRank) * TILE_SIZE,
            TILE_SIZE,
            TILE_SIZE
        );
        // Moved to tile
        ctx.fillRect(
            move.toFile * TILE_SIZE,
            getFlippedRank(move.toRank) * TILE_SIZE,
            TILE_SIZE,
            TILE_SIZE
        );
    }
    // Render static pieces
    for (let rank = 0; rank <= 7; rank++) {
        for (let file = 0; file <= 7; file++) {
            const piece = board[rank][file];
            // Ignore empty squares
            if (piece === Piece.EMPTY) continue;
            // Ignore the held piece
            if (heldPiece.isHolding && heldPiece.rank == rank && heldPiece.file == file) continue;
            const pieceImage = pieceImages.get(piece)
            if (!pieceImage) throw new Error(`Could not get chess piece image for piece=${piece}`);
            // Ignore the piece a premove would land on
            if (premove && premove.toRank === rank && premove.toFile === file) continue;
            // Render the piece (after playing a premove, if one exists)
            if (!premove || premove.fromFile !== file || premove.fromRank !== rank){
                ctx.drawImage(
                    pieceImage, file * TILE_SIZE, getFlippedRank(rank) * TILE_SIZE, TILE_SIZE, TILE_SIZE
                );
            }
        }
    }
    // Render premove
    if (premove){
        ctx.fillStyle = PREMOVE_INDICATOR_COLOR;
        // previous square
        ctx.fillRect(
            premove.fromFile * TILE_SIZE,
            getFlippedRank(premove.fromRank) * TILE_SIZE,
            TILE_SIZE,
            TILE_SIZE
        );
        // to square
        ctx.fillRect(
            premove.toFile * TILE_SIZE,
            getFlippedRank(premove.toRank) * TILE_SIZE,
            TILE_SIZE,
            TILE_SIZE
        );
        // piece image
        const piece = board[premove.fromRank][premove.fromFile];
        if (piece === Piece.EMPTY){
            console.log(`Premove piece is Piece.EMPTY`);
            return;
        }
        const pieceImage = pieceImages.get(piece);
        if (!pieceImage) throw new Error(`Could not get chess piece image for premove of piece=${piece}`);
        ctx.drawImage(
            pieceImage, premove.toFile * TILE_SIZE, getFlippedRank(premove.toRank) * TILE_SIZE, TILE_SIZE, TILE_SIZE
        );
    }
    // Render move indicators
    if (moveIndicators !== null && moveIndicators.length !== 0){
        ctx.fillStyle = MOVE_INDICATOR_COLOR;
        // Draw a circular move indicator for each legal move available
        for (const move of moveIndicators) {
            const rank = move.toRank, file = move.toFile;
            // ctx.beginPath();
            // ctx.arc(
            //     file*TILE_SIZE + TILE_SIZE/2,
            //     getFlippedRank(rank)*TILE_SIZE + TILE_SIZE/2,
            //     TILE_SIZE/12,
            //     0,
            //     2 * Math.PI
            // );
            // ctx.strokeStyle = MOVE_INDICATOR_COLOR;
            // ctx.lineWidth = TILE_SIZE/6;
            // ctx.stroke(); 
            ctx.fillRect(file * TILE_SIZE, getFlippedRank(rank) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            ctx.fill();
        }
    }
    // Render rank numbers down the left edge and file letters along the bottom
    const fontSize = Math.trunc(TILE_SIZE/5);
    ctx.font = `bold ${fontSize}px "Roboto Mono", sans-serif`;
    for (let i = 0; i <= 7; i++) {
        const [file, rank] = getAlgebraicNotation(getFlippedRank(i), i);
        // each label uses the opposite square color
        ctx.fillStyle = i % 2 === 0 ? LIGHT_SQUARE_COLOR : DARK_SQUARE_COLOR;
        ctx.fillText(rank, 4, i * TILE_SIZE + fontSize);
        ctx.fillStyle = i % 2 === 0 ? DARK_SQUARE_COLOR : LIGHT_SQUARE_COLOR;
        ctx.fillText(file, (i + 1) * TILE_SIZE - ctx.measureText(file).width - 4, 8 * TILE_SIZE - 5);
    }
    // Render the piece held
    if (heldPiece.isHolding) {
        const heldPieceImage: HTMLImageElement = pieceImages.get(board[heldPiece.rank][heldPiece.file])!;
        ctx.drawImage(heldPieceImage, heldPiece.x, heldPiece.y, TILE_SIZE, TILE_SIZE);
    }
}