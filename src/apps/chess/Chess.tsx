import { ref, set, onDisconnect, onValue } from "firebase/database";
import { WaitFor, GET, UPDATE, REMOVE, SetOnce, Subscribe, Load, database } from "./networking.js";

import { Fragment, useEffect, useRef, useState } from "react";
import BackButton from "@/components/BackButton";
import IconButton from "@/components/IconButton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Bot, ChessKing, ChessKnight, ChessPawn, ChessQueen, ChevronLeft, ChevronRight, Flag, Globe, Handshake, Users, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useNavigate, useParams } from "react-router-dom";
import { Piece, Color, pieceValues } from "./consts.js";
import { pieceImages } from "./pieceImages.ts";
import type { EngineMove, EngineRequest, Level } from "./engine.ts";
import { Move } from "./move.js";
import { board, castlingRights, enPassant, setBoard, setCastlingRights, setEnPassant } from "./gameState.ts";
import { getOpening } from "./openings.ts";
import { getAllLegalMoves, getLegalMoves, getPositionKey, getPseudoLegalMoves, isChecked, isInBounds } from "./rules.ts";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>
type PageKey = "SelectGamemode" | "MultiplayerConfiguration" | "ComputerConfiguration" | "Board";
type ChessContext = {
    isMultiplayer: boolean,
    isHosting: boolean
    roomCode: string | undefined,
    color: Color,
    computerLevel?: Level  // only when playing against the computer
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
/* Two players sharing the screen, rather than one against an online opponent or the computer */
function isLocalGame(): boolean {
    return !chessContext.isMultiplayer && !chessContext.computerLevel;
}

/* Game state */
type Position = {board: number[][], move: Move | null};  // and the move that led to it
type Game = {
    isOver: boolean,
    isLoading: boolean,                   // still replaying the moves played before rejoining (online only)
    halfMoveClock: number,                // moves since the last capture or pawn move
    positionCounts: Map<string, number>,
    positions: Position[],                // the start, then after every move
    drawOffer: string | null              // color offering a draw (online only)
};
const newGame = (): Game => ({isOver: false, isLoading: false, halfMoveClock: 0, positionCounts: new Map(), positions: [], drawOffer: null});
// Replaced every game, so async code can hold onto its own game and tell when it has ended
let game: Game = newGame();
let moveNumber: number = 0;
// Which of the game's positions is being looked back at, or null for the current one
let viewedPosition: number | null = null;
// The move being animated while stepping through the game: the one that led to this position, played or undone
let slide: {position: number, isUndo: boolean, startTime: number} | null = null;
// Games are numbered within a room, so a rematch never sees the previous game's data
let gameNumber: number = 0;
// [you, opponent] online, [White, Black] locally
let series: [number, number] = [0, 0];
let moveIndicators: Move[],
    lastMove: Move | null = null,
    premove: Move | null = null;
/* Squares and arrows drawn with the right mouse button. A square is an arrow that ends where it starts.
   Cleared by left clicking the board, or once either player moves */
type Square = {rank: number, file: number};
type Annotation = {from: Square, to: Square};
let annotations: Annotation[] = [],
    drawing: Annotation | null = null;  // while the right button is held
let promotionSelection: number | null = null,
    turnToMove: number = Color.WHITE;

/* Rendering */
let ctx: CanvasRenderingContext2D,
    boardLength: number,
    TILE_SIZE: number;
const LIGHT_SQUARE_COLOR = "rgb(173, 189, 143)";
const DARK_SQUARE_COLOR = "rgb(111, 143, 114)";
// the last move, by who played it
const LAST_MOVE_COLOR = "rgba(95, 185, 200, 0.5)";
const MOVE_INDICATOR_COLOR = "rgba(15, 23, 42, 0.4)";
const PREMOVE_INDICATOR_COLOR = "rgba(254, 57, 57, 0.5)";
const SLIDE_TIME = 180;  // ms
const ANNOTATION_COLOR = "rgba(0, 190, 225, 0.9)";

function resetSeries(){
    gameNumber = 0;
    series = [0, 0];
}

/* The online game this tab is playing, kept in session storage so that reloading the page returns to it.
   The series is the score from before this game, since replaying a finished game scores it again */
const ONLINE_GAME_KEY = "chessOnlineGame";
function saveOnlineGame(){
    sessionStorage.setItem(ONLINE_GAME_KEY, JSON.stringify({chessContext, gameNumber, series}));
}
/* Returns whether there was a game to go back to. Links to other rooms take priority over it */
function restoreOnlineGame(linkRoomCode: string | undefined): boolean {
    const saved = JSON.parse(sessionStorage.getItem(ONLINE_GAME_KEY) ?? "null");
    if (!saved || (linkRoomCode && linkRoomCode.toUpperCase() !== saved.chessContext.roomCode)) return false;
    ({chessContext, gameNumber, series} = saved);
    return true;
}

/* /chess/local and /chess/computer, where online games have their room code. Too long to be mistaken for one */
const LOCAL_PATH = "local";
const COMPUTER_PATH = "computer";
/* Two players sharing the screen, or one against the computer if given its level */
function setupOfflineGame(computerLevel?: Level){
    resetSeries();
    chessContext = {
        isMultiplayer: false,
        isHosting: false,
        roomCode: undefined,
        color: Color.WHITE,
        computerLevel
    }
}

function recordPosition(move: Move | null){
    game.positions.push({board: board.map(row => [...row]), move});
}
function viewPosition(index: number | null, UIContext: UIContext){
    viewedPosition = index;
    UIContext.setViewed(index);
    annotations = [];
    drawing = null;
    slide = null;
}
/* Shows the position one move before or after the one on the board, sliding the pieces there */
function stepPosition(direction: -1 | 1, UIContext: UIContext){
    const latest = game.positions.length - 1;
    const current = viewedPosition ?? latest;
    const next = current + direction;
    if (next < 0 || next > latest) return;
    const position = Math.max(current, next);
    const now = performance.now();
    // turning around partway through a slide carries on from where the pieces are
    const isTurningAround = slide?.position === position;
    const elapsed = isTurningAround ? Math.min(SLIDE_TIME, now - slide!.startTime) : SLIDE_TIME;
    viewPosition(next === latest ? null : next, UIContext);
    slide = {position, isUndo: direction === -1, startTime: now - (SLIDE_TIME - elapsed)};
}

function applyDefaults(UIContext: UIContext){
    game = newGame();
    moveNumber = 0;
    lastMove = null;
    moveIndicators = [];
    annotations = [];
    drawing = null;
    premove = null;
    promotionSelection = null;
    viewPosition(null, UIContext);
    turnToMove = Color.WHITE;
    setCastlingRights(0b1111);
    setEnPassant(0b0000_0000_0000_0000);
    UIContext.setGameOverText(`...`);
    UIContext.setMoveHistory([]);
    resetBoard(UIContext);
    UIContext.setBottomColor(chessContext.color);
    recordPosition(null);
    countPosition();
}

export default function Chess(){
    // invite links (/chess/ABCD) skip straight to joining the room, /chess/local to a local game,
    // and /chess/computer to picking the computer's level
    const {roomCode} = useParams();
    const navigate = useNavigate();
    const [selected, setSelected] = useState<PageKey>(() => {
        if (roomCode?.toLowerCase() === LOCAL_PATH){
            setupOfflineGame();
            return "Board";
        }
        if (roomCode?.toLowerCase() === COMPUTER_PATH) return "ComputerConfiguration";
        if (restoreOnlineGame(roomCode)) return "Board";
        return roomCode ? "MultiplayerConfiguration" : "SelectGamemode";
    });
    // Show the kind of game in the URL. The online menu has its own, since it's where rooms are made and joined
    useEffect(() => {
        if (selected === "SelectGamemode") navigate("/chess", {replace: true});
        else if (selected === "ComputerConfiguration") navigate(`/chess/${COMPUTER_PATH}`, {replace: true});
        else if (selected === "Board") navigate(`/chess/${chessContext.roomCode ?? (chessContext.computerLevel ? COMPUTER_PATH : LOCAL_PATH)}`, {replace: true});
    }, [selected, navigate]);
    const [version, setVersion] = useState<number>(0);
    const pages = {
        SelectGamemode: 
            <SelectGamemode setSelected={setSelected}/>,
        MultiplayerConfiguration: 
            <MultiplayerConfiguration setSelected={setSelected}/>,
        ComputerConfiguration:
            <ComputerConfiguration setSelected={setSelected}/>,
        Board: 
            <Board key={version} setVersion={setVersion} setSelected={setSelected}/>
    }
    // Fixed to the visible part of the screen (dvh excludes the mobile address bar) so the page never scrolls.
    // The menus may still scroll internally if they don't fit, but the board never does
    return <>
    <div className={`no-page-scroll fixed inset-0 h-dvh flex justify-center items-center-safe overscroll-none bg-radial from-slate-800 to-slate-950 m-0 p-0
        ${selected === "Board" ? "overflow-hidden touch-none select-none" : "overflow-y-auto"}`} id="body">
        {pages[selected]}
    </div>
    </>;
};

/* Buttons (or inputs) in rows, picked with the arrow keys or WASD, then Enter. Starts on the first.
   buttonsRef goes on any element around them */
function useButtonGrid(columns = 2){
    const buttonsRef = useRef<HTMLDivElement | null>(null);
    const [highlighted, setHighlighted] = useState<number>(0);
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            // leave browser shortcuts alone, like Alt+Left to go back
            if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
            const buttons = buttonsRef.current?.querySelectorAll<HTMLElement>("button, input");
            if (!buttons) return;
            const key = event.key.toLowerCase();
            // while typing, only move with arrow keys that the text cursor has no use for
            const input = event.target instanceof HTMLInputElement ? event.target : null;
            if (input && !["arrowup", "arrowdown", "arrowright"].includes(key)) return;
            if (input && key === "arrowright" && input.selectionStart !== input.value.length) return;

            const column = highlighted % columns;
            // a single row may be stacked on narrow screens, so up and down move along it too
            const rowLength = buttons.length <= columns ? 1 : columns;
            let next = -1;
            if (key === "arrowleft" || key === "a") next = column > 0 ? highlighted - 1 : -1;
            else if (key === "arrowright" || key === "d") next = column < columns - 1 ? highlighted + 1 : -1;
            else if (key === "arrowup" || key === "w") next = highlighted - rowLength;
            else if (key === "arrowdown" || key === "s") next = highlighted + rowLength;
            // a focused button already handles Enter by itself
            else if (key === "enter" && !(document.activeElement instanceof HTMLButtonElement)) buttons[highlighted]?.click();
            if (!buttons[next]) return;
            // otherwise the key would also be typed into a newly focused input
            event.preventDefault();
            buttons[next].focus();
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [highlighted, columns]);
    return {buttonsRef, highlighted, setHighlighted};
}
const getGlow = (isHighlighted: boolean) => isHighlighted
    ? "border-cyan-400 shadow-[0_0_40px_-4px] shadow-cyan-400/60"
    : "border-slate-700 shadow-2xl";

function SelectGamemode({setSelected}: {setSelected: Setter<PageKey>}){
    const startLocalGame = (): void => {
        setupOfflineGame();
        setSelected("Board");
    }
    return <>
    <BackButton hasEscapeKey/>
    <GamemodeButtons options={[
        {label: "Local", Icon: Users, onClick: startLocalGame},
        {label: "Online", Icon: Globe, onClick: () => setSelected("MultiplayerConfiguration")},
        {label: "Computer", Icon: Bot, onClick: () => setSelected("ComputerConfiguration")}
    ]}/>
    </>
}

function ComputerConfiguration({setSelected}: {setSelected: Setter<PageKey>}){
    const startGame = (level: Level): void => {
        setupOfflineGame(level);
        setSelected("Board");
    }
    return <>
    <BackButton onClick={() => setSelected("SelectGamemode")} hasEscapeKey/>
    <GamemodeButtons options={[
        {label: "Easy", Icon: ChessPawn, onClick: () => startGame("easy")},
        {label: "Medium", Icon: ChessKnight, onClick: () => startGame("medium")},
        {label: "Hard", Icon: ChessQueen, onClick: () => startGame("hard")}
    ]}/>
    </>
}

/* A row of large buttons, stacked on phones held upright */
function GamemodeButtons({options}: {options: {label: string, Icon: LucideIcon, onClick: () => void}[]}){
    const {buttonsRef, highlighted, setHighlighted} = useButtonGrid(options.length);
    return <div ref={buttonsRef} className="flex gap-3 max-sm:portrait:flex-col max-sm:portrait:gap-5 sm:gap-4 lg:gap-6">
        {options.map(({label, Icon, onClick}, index) => (
            <GamemodeButton key={label} label={label} onClick={onClick} isHighlighted={highlighted === index} onHighlight={() => setHighlighted(index)}>
                <Icon className="size-full" strokeWidth={1.5}/>
            </GamemodeButton>
        ))}
    </div>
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
        className={`flex aspect-square w-36 max-sm:portrait:w-[min(16rem,26dvh)] sm:w-48 lg:w-64 2xl:w-80 flex-col items-center justify-center gap-4 2xl:gap-6 rounded-xl border bg-slate-900 outline-none transition duration-200 hover:cursor-pointer ${getGlow(isHighlighted)}`}>
        <span className={`size-8 max-sm:portrait:size-16 lg:size-12 2xl:size-16 transition-colors ${isHighlighted ? "text-cyan-300" : "text-slate-400"}`}>{children}</span>
        <span className="text-lg max-sm:portrait:text-2xl lg:text-2xl 2xl:text-3xl font-bold text-white">{label}</span>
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

    const {buttonsRef, highlighted, setHighlighted} = useButtonGrid();
    const codeInputRef = useRef<HTMLInputElement | null>(null);
    const hasLeft = useRef<boolean>(false);
    const hasOpenedLink = useRef<boolean>(false);

    // Delete the room so its link can't lead to an empty game
    const closeRoom = (code: string) => {
        // otherwise closing the tab later would write hostConnected, bringing part of the room back
        onDisconnect(ref(database, `chess/rooms/${code}/playerInfo/hostConnected`)).cancel();
        REMOVE(`chess/rooms/${code}`);
    }
    const goBack = () => {
        hasLeft.current = true;
        if (isHosting) closeRoom(hostRoomCode);
        sessionStorage.removeItem(HOSTED_ROOM_KEY);
        setSelected("SelectGamemode");
    }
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
        sessionStorage.removeItem(HOSTED_ROOM_KEY);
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
        sessionStorage.removeItem(HOSTED_ROOM_KEY);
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
    <BackButton onClick={goBack} hasEscapeKey/>
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-6 2xl:p-10 text-center shadow-2xl">
        {isHosting ? <div className="flex w-[min(18rem,calc(100vw-5rem))] 2xl:w-96 flex-col items-center gap-5 2xl:gap-8">
            <p className="text-base 2xl:text-lg text-slate-300">Room code</p>
            <p className="pl-[0.2em] text-6xl 2xl:text-7xl font-bold tracking-[0.2em]">{hostRoomCode}</p>
            <button onClick={() => copyLink(hostRoomCode)}
                className="w-full rounded-xl bg-white py-4 text-lg 2xl:text-xl font-bold text-slate-900 transition-colors hover:cursor-pointer hover:bg-slate-200">
                {linkCopied ? "Link copied" : "Copy invite link"}
            </button>
            <p role="status" className="animate-pulse text-base 2xl:text-lg text-slate-300">
                You're {hostColor === Color.WHITE ? "White" : "Black"}<br/>Waiting for opponent...
            </p>
        </div>
        : <div ref={buttonsRef} className="flex flex-col items-center gap-5 2xl:gap-8 [--card:min(9rem,calc((100vw-5.5rem)/2))] 2xl:[--card:11rem] [@media(max-height:30rem)]:[--card:7rem] [@media(max-height:30rem)]:flex-row">
            {/* Picking a color creates the room */}
            <div className="flex flex-col gap-3 2xl:gap-5">
                <h1 className="text-base 2xl:text-lg text-slate-300">Create a room as</h1>
                <div className="flex gap-3 2xl:gap-5">
                    {[{color: Color.WHITE, name: "White"}, {color: Color.BLACK, name: "Black"}].map(({color, name}, index) => (
                        <button key={name} onClick={() => hostRoom(color)} onFocus={() => setHighlighted(index)}
                            onMouseEnter={(event) => event.currentTarget.focus()}
                            className={`flex w-(--card) flex-col items-center gap-2 2xl:gap-4 rounded-xl border bg-slate-900 p-3 2xl:p-5 text-xl font-bold outline-none transition duration-200 hover:cursor-pointer ${getGlow(highlighted === index)}`}>
                            <ChessKing strokeWidth={1.5} className={`my-2 size-18 2xl:size-20 [@media(max-height:30rem)]:size-12 ${color === Color.WHITE ? "fill-white text-slate-400" : "fill-black text-slate-300"}`}/>
                            {name}
                        </button>
                    ))}
                </div>
            </div>
            <p className="text-base 2xl:text-lg text-slate-400">or</p>
            <form onSubmit={(event) => {
                event.preventDefault();  // don't reload the page
                joinRoom(codeInputRef.current?.value ?? "");
            }} className="flex w-[calc(2*var(--card)+0.75rem)] 2xl:w-[calc(2*var(--card)+1.25rem)] flex-col gap-3 2xl:gap-5">
                <label htmlFor="roomCode" className="text-base 2xl:text-lg text-slate-300">Join with a code</label>
                <div className="flex gap-3 2xl:gap-5">
                    <input id="roomCode" type="text" ref={codeInputRef}
                        defaultValue={linkRoomCode} maxLength={4} placeholder="ABCD"
                        autoComplete="off" autoCapitalize="characters" spellCheck={false}
                        onFocus={() => setHighlighted(2)} onChange={() => setJoinError("")}
                        className="w-(--card) rounded-xl border border-slate-700 bg-slate-800 py-4 text-center text-xl font-bold uppercase tracking-widest outline-none transition duration-200 placeholder:text-slate-600 focus:border-cyan-400 focus:shadow-[0_0_40px_-4px] focus:shadow-cyan-400/60"/>
                    <button type="submit" disabled={isJoining} onFocus={() => setHighlighted(3)}
                        onMouseEnter={(event) => event.currentTarget.focus()}
                        className={`flex-1 rounded-xl border bg-white text-xl font-bold text-slate-900 outline-none transition duration-200 ${highlighted === 3 ? getGlow(true) : "border-white"} enabled:hover:cursor-pointer enabled:hover:bg-slate-200 disabled:opacity-50`}>
                        {isJoining ? "Joining" : "Join"}
                    </button>
                </div>
                {/* always takes up a line, so an error doesn't move everything */}
                <p role="alert" className="min-h-5 2xl:min-h-6 text-sm 2xl:text-base text-red-400">{joinError}</p>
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
    viewed: number | null,

    setShowPromotion: Setter<boolean>,
    setShowRestart: Setter<boolean>,
    setGameOverText: Setter<string>,
    setMoveHistory: Setter<Move[]>,
    setViewed: Setter<number | null>,
    setBottomColor: Setter<Color>,
}
function Board({setVersion, setSelected}: {setVersion: Setter<number>, setSelected: Setter<PageKey>}){
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [showPromotion, setShowPromotion] = useState<boolean>(false);
    const [showRestart, setShowRestart] = useState<boolean>(false);
    const [gameOverText, setGameOverText] = useState<string>("...");
    const [moveHistory, setMoveHistory] = useState<Move[]>([]);
    const [viewed, setViewed] = useState<number | null>(null);
    // whose side of the board is at the bottom, which local games change every turn
    const [bottomColor, setBottomColor] = useState<Color>(chessContext.color);
    const UIContext: UIContext = {
        showPromotion,
        showRestart,
        gameOverText,
        moveHistory,
        viewed,

        setShowPromotion,
        setShowRestart,
        setGameOverText,
        setMoveHistory,
        setViewed,
        setBottomColor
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
        let animationFrame: number, timestampInterval: NodeJS.Timeout;
        const resizeCanvas = async () => {
            const canvas = canvasRef.current;
            if (!canvas) throw new Error("chess canvas not found");
            // Set the 2d context
            const ctxOrNull = canvas.getContext("2d");
            if (!ctxOrNull) throw new Error(`Could not get 2D rendering context from canvas`);
            ctx = ctxOrNull
            // Fill the screen, leaving room for the captured pieces and the opening's name above and below the board,
            // and for the move panel: below it in portrait, or beside it in landscape
            const body = document.getElementById("body")!;
            const isPortrait = window.matchMedia("(orientation: portrait)").matches;
            const availableLength = isPortrait
                ? Math.min(body.offsetWidth - 32, body.offsetHeight - (isLocalGame() ? 284 : 348))
                : Math.min(body.offsetWidth - 304, body.offsetHeight - 80);
            // whole pixels per square, so that their edges are sharp
            boardLength = 8 * Math.floor(availableLength / 8);
            // Fit the canvas and the chess squares to match the new window dimensions
            TILE_SIZE = boardLength / 8;
            // Draw at the screen's full resolution, which phones have several pixels of per CSS pixel
            const pixelRatio = window.devicePixelRatio;
            canvas.width = Math.round(boardLength * pixelRatio);
            canvas.height = canvas.width;
            canvas.style.width = canvas.style.height = `${boardLength}px`;
            ctx.setTransform(canvas.width / boardLength, 0, 0, canvas.width / boardLength, 0, 0);
        }
        resizeCanvas();
        // refit whenever the space itself changes, however that happened, rather than relying on window resize events
        const resizeObserver = new ResizeObserver(resizeCanvas);
        resizeObserver.observe(document.getElementById("body")!);
        const init = async () => {
            applyDefaults(UIContext);
            const thisGame = game;
            if (chessContext.isMultiplayer){
                saveOnlineGame();
                movesLoaded = replayMoves(UIContext);
            } else sessionStorage.removeItem(ONLINE_GAME_KEY);
            if (chessContext.computerLevel) engine = new Worker(new URL("./engine.worker.ts", import.meta.url), {type: "module"});
            // redraw in step with the screen, whatever its refresh rate
            const renderFrame = () => {
                animationFrame = requestAnimationFrame(renderFrame);
                render();
            }
            renderFrame();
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
            if (chessContext.isMultiplayer) await movesLoaded;
            if (!isLocalGame() && !thisGame.isOver && turnToMove !== chessContext.color) await receiveMove(UIContext);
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
            engine?.terminate();
            engine = null;
            resizeObserver.disconnect();
            cancelAnimationFrame(animationFrame);
            clearInterval(timestampInterval);
        };
    // Set up once per game. UIContext is a new object on every render, so depending on it loops forever
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const actions = useGameActions(UIContext);
    const gameOver = useGameOver(showRestart, gameOverText, setVersion, setSelected);

    const clearVisuals = () => {
        heldPiece.isHolding = false;
        moveIndicators = [];
    }
    // Escape asks before leaving the game
    const [isLeaving, setIsLeaving] = useState<boolean>(false);
    const [pressedEscape, setPressedEscape] = useState<boolean>(false);
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            // the dialog already used this press to close itself
            if (event.key !== "Escape" || event.defaultPrevented) return;
            // put down any piece being dragged
            heldPiece.isHolding = false;
            moveIndicators = [];
            setPressedEscape(true);
            setIsLeaving(true);
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);
    // Look back through the game's moves, except in local games
    const step = (direction: -1 | 1) => {
        // a move waiting on its promotion piece isn't a position yet
        if (showPromotion) return;
        heldPiece.isHolding = false;
        moveIndicators = [];
        stepPosition(direction, UIContext);
    }
    useEffect(() => {
        // the leave dialog uses the arrow keys too
        if (isLocalGame() || isLeaving) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === "ArrowLeft") step(-1);
            else if (event.key === "ArrowRight") step(1);
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    });
    const review: Review | null = !isLocalGame() ? {
        canGoBack: moveHistory.length > 0 && viewed !== 0 && !showPromotion,
        canGoForward: viewed !== null && !showPromotion,
        step
    } : null;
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
    /* Right button: highlight a square, or drag to draw an arrow */
    const getSquare = (event: React.MouseEvent): Square | null => {
        const { mouseX, mouseY } = getMousePos(event);
        // the mouse position includes the canvas border
        const border = canvasRef.current!.clientLeft;
        const file = Math.floor((mouseX - border) / TILE_SIZE);
        const rank = Math.floor((mouseY - border) / TILE_SIZE);
        return isInBounds(rank, file) ? {rank: getFlippedRank(rank), file: getFlippedFile(file)} : null;
    }
    const startDrawing = (event: React.MouseEvent) => {
        // right clicking while dragging a piece puts it back instead
        if (heldPiece.isHolding){
            heldPiece.isHolding = false;
            moveIndicators = [];
            return;
        }
        const square = getSquare(event);
        if (square) drawing = {from: square, to: square};
    }
    const finishDrawing = (event: React.MouseEvent) => {
        const from = drawing?.from, to = getSquare(event);
        drawing = null;
        if (from && to) toggleAnnotation({from, to: snapToLine(from, to)});
    }
    const handleContextMenu = (event: React.MouseEvent) => {
        // no browser menu on the board, or anywhere else if that's where an arrow was let go
        if (event.target === canvasRef.current || drawing) event.preventDefault();
        if (event.target !== canvasRef.current) drawing = null;
    }
    /* Desktop/Mouse */
    const handleMouseDown = (event: React.MouseEvent) => {
        if (event.button === 2) return startDrawing(event);
        if (event.button !== 0) return;
        annotations = [];
        drawing = null;
        // past positions can't be played on, so go back to the game
        if (viewedPosition !== null) return viewPosition(null, UIContext);
        const { mouseX, mouseY } = getMousePos(event);
        const file = Math.floor(mouseX / TILE_SIZE);
        const rank = Math.floor(mouseY / TILE_SIZE);
        pickupPiece(getFlippedRank(rank), getFlippedFile(file), showPromotion, showRestart);
        // Update piece held
        heldPiece.x = mouseX - 0.5 * TILE_SIZE;
        heldPiece.y = mouseY - 0.5 * TILE_SIZE;
    }
    const handleMouseMove = (event: React.MouseEvent) => {
        if (drawing){
            // the button may have been let go outside of the window
            if (event.buttons & 2) drawing.to = snapToLine(drawing.from, getSquare(event) ?? drawing.from);
            else drawing = null;
        }
        if (!heldPiece.isHolding) return;
        const { mouseX, mouseY } = getMousePos(event);
        heldPiece.x = mouseX - 0.5 * TILE_SIZE;
        heldPiece.y = mouseY - 0.5 * TILE_SIZE;
    }
    const handleMouseUp = (event: React.MouseEvent) => {
        if (event.button === 2) return finishDrawing(event);
        if (event.button !== 0) return;
        if (!heldPiece.isHolding) return;
        const { mouseX, mouseY } = getMousePos(event);
        const file = Math.floor(mouseX / TILE_SIZE);
        const rank = Math.floor(mouseY / TILE_SIZE);
        if (!isInBounds(rank, file)) return;
        clearVisuals();
        releasePiece(getFlippedRank(rank), getFlippedFile(file), UIContext);
    }
    /* Mobile/Touch */
    const handleTouchStart = (event: React.TouchEvent) => {
        annotations = [];
        if (viewedPosition !== null){
            return viewPosition(null, UIContext);
        }
        const { touchX, touchY } = getTouchPos(event)
        const file = Math.floor(touchX / TILE_SIZE);
        const rank = Math.floor(touchY / TILE_SIZE);
        pickupPiece(getFlippedRank(rank), getFlippedFile(file), showPromotion, showRestart);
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
        releasePiece(getFlippedRank(rank), getFlippedFile(file), UIContext);
    }

    // as of the position on the board, which may be an earlier one
    const shownPositions = game.positions.slice(0, (viewed ?? moveHistory.length) + 1);
    const opening = getOpening(shownPositions.map(({board}) => board));

    // what leaving would cost, if anything
    let leaveWarning: string | null = null;
    if (!gameOver && chessContext.isMultiplayer) leaveWarning = "You'll resign the game";
    else if (!gameOver && moveHistory.length > 0) leaveWarning = "This game won't be saved";

    return <>
    {/* Hidden while promoting in a local game, since that move is still waiting on a selection */}
    {(chessContext.isMultiplayer || !showPromotion) && <BackButton onClick={() => {
        setPressedEscape(false);
        setIsLeaving(true);
    }}/>}
    <div onContextMenu={handleContextMenu} className="flex w-full h-full justify-center items-center">
        {/* Board and move list */}
        <div className="relative flex md:landscape:space-x-8 max-w-screen max-h-full items-center">
            <div className="relative">
                <canvas ref={canvasRef} 
                    width="42" 
                    height="42"
                    className="box-content border-6 sm:border-8 border-slate-900 rounded-xl shadow-2xl ring-1 ring-slate-700"
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    />
                {/* The opening is above the board on mobile, below it on desktop.
                    Against an opponent who isn't sharing the screen, only this player's captures are shown */}
                <div className={`${CAPTION_ROW} bottom-full mb-0.5`}>
                    <OpeningName opening={opening} className="md:landscape:hidden"/>
                    {isLocalGame() && <Captures positions={shownPositions} color={-bottomColor}/>}
                </div>
                <div className={`${CAPTION_ROW} top-full mt-0.5`}>
                    <OpeningName opening={opening} className="hidden md:landscape:block"/>
                    <Captures positions={shownPositions} color={bottomColor} showsDeficit={!isLocalGame()}/>
                </div>
            </div>
            <MobileMoveList moveHistory={moveHistory} viewed={viewed} review={review} gameOver={gameOver} actions={actions}/>
            <MoveList moveHistory={moveHistory} viewed={viewed} review={review} gameOver={gameOver} actions={actions}/>
        </div>
        {/* <!-- Pawn Promotion Selection --> */}
        {showPromotion && <PromotionWindow UIContext={UIContext}/>}
    </div>
    <Dialog open={isLeaving} onOpenChange={setIsLeaving}>
        <DialogContent showCloseButton={false} {...(!pressedEscape && {"aria-describedby": undefined})}
            className="w-fit justify-items-center gap-6 2xl:gap-8 rounded-xl border-slate-700 bg-slate-900 p-6 2xl:p-10 text-center font-roboto text-white shadow-2xl sm:max-w-none">
            <LeavePrompt pressedEscape={pressedEscape} warning={leaveWarning} onStay={() => setIsLeaving(false)} onLeave={() => {
                if (chessContext.isMultiplayer) leaveRoom();
                setSelected("SelectGamemode");
            }}/>
        </DialogContent>
    </Dialog>
    </>
}

/* A thin line of text and icons along the board's edge, positioned absolutely so it never moves the board */
const CAPTION_ROW = "absolute inset-x-0 flex h-7 items-center gap-3 px-1 text-xs leading-5 md:text-sm md:leading-5";

function OpeningName({opening, className}: {opening: string | null | undefined, className: string}){
    return opening && <p role="status" className={`min-w-0 truncate text-slate-300 ${className}`}>{opening}</p>;
}

/* The pieces that color has taken, and how far ahead they are in material.
   Being behind is only shown on request, since the other player's captures would already say so */
const PIECE_NAMES = ["", "pawn", "knight", "bishop", "rook", "queen"];
function Captures({positions, color, showsDeficit = false}: {positions: Position[], color: number, showsDeficit?: boolean}){
    const counts = [0, 0, 0, 0, 0, 0];
    for (const {move} of positions){
        if (!move || Math.sign(move.piece) !== color) continue;
        const captured = move.isEnPassant ? Piece.WHITE_PAWN : Math.abs(move.capturedPiece);
        if (captured !== Piece.EMPTY) counts[captured]++;
    }
    // counted from the board rather than the captures, so that it includes promotions
    const advantage = color * (positions.at(-1)?.board.flat() ?? [])
        .reduce((total, piece) => total + Math.sign(piece) * (pieceValues.get(Math.abs(piece)) ?? 0), 0);
    const captured = counts.map((count, type) => ({count, type})).filter(({count}) => count > 0);
    const shownAdvantage = advantage > 0 ? `+${advantage}` : (advantage < 0 && showsDeficit) ? `−${-advantage}` : null;
    if (captured.length === 0 && !shownAdvantage) return null;

    const label = [
        `Captured by ${getColorName(color)}: ${captured.map(({count, type}) => `${count} ${PIECE_NAMES[type]}${count > 1 ? "s" : ""}`).join(", ") || "nothing"}`,
        shownAdvantage && `material ${shownAdvantage}`
    ].filter(Boolean).join("; ");
    return <div role="img" aria-label={label} className="ml-auto flex shrink-0 items-center gap-2">
        {shownAdvantage && <span className="text-sm md:text-base font-bold text-white">{shownAdvantage}</span>}
        {captured.length > 0 && <div className="flex">
            {captured.flatMap(({count, type}) => Array.from({length: count}, (_, i) => (
                <img key={`${type}-${i}`} src={pieceImages.get(-color * type)!.src} alt="" draggable={false}
                    // the images have empty space on their sides, most of all for pawns.
                    // Black pieces are outlined, or they'd disappear into the background
                    className={`size-5 md:size-7 ${i === 0 ? "" : type === Piece.WHITE_PAWN ? "-ml-2 md:-ml-3" : "-ml-0.5"} ${color === Color.WHITE ? "[filter:drop-shadow(0.5px_0_0_#94a3b8)_drop-shadow(-0.5px_0_0_#94a3b8)_drop-shadow(0_0.5px_0_#94a3b8)_drop-shadow(0_-0.5px_0_#94a3b8)]" : ""}`}/>
            )))}
        </div>}
    </div>
}

function LeavePrompt({pressedEscape, warning, onStay, onLeave}: {pressedEscape: boolean, warning: string | null, onStay: () => void, onLeave: () => void}){
    const {buttonsRef, highlighted, setHighlighted} = useButtonGrid();
    return <>
        <div className="flex flex-col items-center gap-3">
            <DialogTitle className="text-lg leading-snug 2xl:text-2xl font-bold">Are you sure you want to leave?</DialogTitle>
            {warning && <p className="text-sm 2xl:text-lg text-slate-300">{warning}</p>}
            {pressedEscape && <DialogDescription className="rounded-lg bg-slate-800 px-2 py-1 text-xs 2xl:text-sm text-slate-400">
                You pressed <kbd className="rounded border border-slate-600 px-1 font-roboto text-slate-200">Esc</kbd>
            </DialogDescription>}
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

/* Looking back through the moves, or null when that's not available */
type Review = {canGoBack: boolean, canGoForward: boolean, step: (direction: -1 | 1) => void};
function StepButtons({canGoBack, canGoForward, step}: Review){
    const className = "flex h-8 w-11 items-center justify-center rounded-lg border border-slate-700 text-white transition-colors touch-manipulation enabled:hover:cursor-pointer enabled:hover:bg-slate-800 disabled:opacity-30";
    return <div className="flex shrink-0 justify-center gap-2">
        <button aria-label="Previous move" disabled={!canGoBack} onClick={() => step(-1)} className={className}><ChevronLeft size={18}/></button>
        <button aria-label="Next move" disabled={!canGoForward} onClick={() => step(1)} className={className}><ChevronRight size={18}/></button>
    </div>
}

/* The turns to list, by index: the latest ones, or further back if that's where the viewed move is */
function getShownTurns(moveCount: number, viewedMove: number, maxTurns: number): {first: number, end: number, total: number} {
    const total = Math.ceil(moveCount / 2);
    const first = Math.max(0, Math.min(total - maxTurns, Math.floor(viewedMove / 2)));
    return {first, end: Math.min(total, first + maxTurns), total};
}

type MovePanelProps = {moveHistory: Move[], viewed: number | null, review: Review | null, gameOver: GameOver | null, actions: GameActions | null};
function MoveList({moveHistory, viewed, review, gameOver, actions}: MovePanelProps){
    const viewedMoveRef = useRef<HTMLParagraphElement | null>(null);
    const isGameOver = gameOver !== null;
    // the move that led to the position on the board, which is -1 at the start of the game
    const viewedMove = (viewed ?? moveHistory.length) - 1;
    const {first, end, total} = getShownTurns(moveHistory.length, Math.max(0, viewedMove), 10);
    // keep the viewed move in view, including when the result takes some of the list's space
    useEffect(() => {
        viewedMoveRef.current?.scrollIntoView({block: "nearest"});
    }, [moveHistory, viewedMove, isGameOver]);

    return <div className="bg-slate-900 w-60 h-full rounded-xl p-4 hidden md:landscape:flex flex-col max-h-[90dvh] space-y-3 border border-slate-700 shadow-2xl">
        <h1 className="font-bold text-lg">Move History</h1>
        {/* One row per turn: number, White's move, Black's move */}
        <div className="grid grid-cols-[2rem_1fr_1fr] items-center gap-y-1 text-sm overflow-y-auto scroll-smooth empty:hidden [scrollbar-width:thin] [scrollbar-color:var(--color-slate-600)_transparent]">
            {first > 0 && <p className="col-span-3 text-slate-500">...</p>}
            {moveHistory.slice(2 * first, 2 * end).map((move, i) => {
                const index = 2 * first + i;
                const isViewed = index === viewedMove;
                return <Fragment key={index}>
                    {index % 2 === 0 && <p className="text-slate-500">{index / 2 + 1}.</p>}
                    <p ref={isViewed ? viewedMoveRef : null} className={`rounded-md px-2 py-1 ${isViewed ? "bg-slate-700 font-bold text-white" : "text-slate-300"}`}>
                        {move.notation}
                    </p>
                </Fragment>
            })}
            {end < total && <p className="col-span-3 text-slate-500">...</p>}
        </div>
        {review && <StepButtons {...review}/>}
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
function MobileMoveList({moveHistory, viewed, review, gameOver, actions}: MovePanelProps){
    const turns = Array.from({length: Math.ceil(moveHistory.length / 2)}, (_, turn) => moveHistory.slice(2 * turn, 2 * turn + 2));
    const viewedMove = (viewed ?? moveHistory.length) - 1;
    const {first, end, total} = getShownTurns(moveHistory.length, Math.max(0, viewedMove), 2);
    const isWhiteTurn = moveHistory.length % 2 === 0;

    return <div className="md:landscape:hidden absolute top-full left-0 mt-9 w-full flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm
        landscape:top-0 landscape:left-full landscape:mt-0 landscape:ml-3 landscape:w-max landscape:min-w-28 landscape:max-w-[calc((100vw-100vh)/2-0.5rem)] landscape:px-2 landscape:text-xs landscape:flex-col-reverse landscape:items-start">
        {gameOver ? <GameOverPanel {...gameOver} review={review}/> : <>
        <div className="text-slate-300">
            <SeriesScore isShort/>
            {first > 0 && <p className="text-slate-500">...</p>}
            {turns.slice(first, end).map((turn, i) => (
                <p key={first + i}>
                    <span className="text-slate-500">{first + i + 1}.</span>
                    {turn.map((move, j) => (
                        <Fragment key={j}> <span className={(2 * (first + i) + j === viewedMove) ? "font-bold text-white" : ""}>{move.notation}</span></Fragment>
                    ))}
                </p>
            ))}
            {end < total && <p className="text-slate-500">...</p>}
        </div>
        <div className="flex flex-col items-end gap-2 landscape:items-start">
            {review && <StepButtons {...review}/>}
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
    if (series[0] + series[1] === 0) return null;
    const [firstName, secondName] = isLocalGame() ? ["White", "Black"] : ["You", chessContext.isMultiplayer ? "Opponent" : "Computer"];
    return <p className="whitespace-nowrap text-xs text-slate-400">
        {firstName} <span className="text-sm font-bold text-white">{series[0]} – {series[1]}</span>{!isShort && ` ${secondName}`}
    </p>
}

type GameActions = {
    resignLabel: string,
    drawOffer: "sent" | "received" | null,
    resign: () => void,
    draw: (() => void) | null,  // offers a draw online, or accepts one that was offered. The computer doesn't take draws
    declineDraw: () => void,
    claimCountdown: number | null,  // seconds until a disconnected opponent's game can be claimed
    claimWin: () => void
}
type GameResult = {reason: "resignation" | "agreement" | "abandonment", winner?: string};

/* Keeps this player's connected status up to date, and counts down while the opponent is disconnected.
   Null while they're connected. The countdown restarts if either player's connection comes back */
const CLAIM_WIN_AFTER = 60_000;
function useClaimCountdown(): number | null {
    const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
    useEffect(() => {
        if (!chessContext.isMultiplayer) return;
        const getConnectedPath = (isHost: boolean) => `${getRoomPath()}/playerInfo/${getSide(isHost)}Connected`;
        const myConnectedRef = ref(database, getConnectedPath(chessContext.isHosting));
        let isConnected = false;
        let isOpponentConnected = true;
        let interval: ReturnType<typeof setInterval> | undefined;
        const restart = () => {
            clearInterval(interval);
            // while offline yourself, there's no telling whether the opponent is still there
            if (!isConnected || isOpponentConnected) return setSecondsLeft(null);
            const claimableAt = Date.now() + CLAIM_WIN_AFTER;
            const tick = () => setSecondsLeft(Math.max(0, Math.ceil((claimableAt - Date.now()) / 1_000)));
            tick();
            interval = setInterval(tick, 250);
        }
        const stopConnection = Subscribe<boolean>(".info/connected", connected => {
            isConnected = connected === true;
            if (isConnected){
                // the database forgets this once it's been used, so set it up on every reconnect
                onDisconnect(myConnectedRef).set(false);
                set(myConnectedRef, true);
            }
            restart();
        });
        // after switching networks, the old connection can take a minute to time out and report this player gone
        const stopSelf = onValue(myConnectedRef, snapshot => {
            if (isConnected && snapshot.val() === false) set(myConnectedRef, true);
        });
        const stopOpponent = Subscribe<boolean>(getConnectedPath(!chessContext.isHosting), connected => {
            isOpponentConnected = connected !== false;
            restart();
        });
        return () => {
            clearInterval(interval);
            stopConnection();
            stopSelf();
            stopOpponent();
            // moving to another page of the site keeps the connection open, so it has to be reported here
            set(myConnectedRef, false);
        }
    }, []);
    return secondsLeft;
}

/* Resigning and agreeing to a draw. Null when neither is possible */
function useGameActions(UIContext: UIContext): GameActions | null {
    const [drawOffer, setDrawOffer] = useState<string | null>(null);
    const claimCountdown = useClaimCountdown();

    // follow the opponent's draw offers and either player ending the game
    useEffect(() => {
        if (!chessContext.isMultiplayer) return;
        const thisGame = game;
        const stopOffers = Subscribe<string>(`${getGamePath()}/drawOffer`, offer => {
            thisGame.drawOffer = offer;
            setDrawOffer(offer);
        });
        const stopResult = Subscribe<GameResult>(`${getGamePath()}/result`, async result => {
            // the final position has to be on the board first
            await movesLoaded;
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
        resignLabel: isLocalGame() ? `${turnToMove === Color.WHITE ? "White" : "Black"} resigns?` : "Resign?",
        drawOffer: null,
        resign: () => applyResult({reason: "resignation", winner: getColorName(isLocalGame() ? -turnToMove : -chessContext.color)}, UIContext),
        draw: isLocalGame() ? () => applyResult({reason: "agreement"}, UIContext) : null,
        declineDraw: () => {},
        claimCountdown: null,
        claimWin: () => {}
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
        declineDraw: () => REMOVE(`${getGamePath()}/drawOffer`),
        claimCountdown,
        claimWin: () => publishResult({reason: "abandonment", winner: myColor})
    }
}

function applyResult({reason, winner}: GameResult, UIContext: UIContext){
    if (reason === "agreement") endGame("Draw by agreement", null, UIContext);
    else if (winner === "white") endGame(`White wins by ${reason}`, Color.WHITE, UIContext);
    else endGame(`Black wins by ${reason}`, Color.BLACK, UIContext);
}

/* Remounted after every move, which cancels an unanswered confirmation */
function GameControls({resignLabel, drawOffer, resign, draw, declineDraw, claimCountdown, claimWin}: GameActions){
    const [confirming, setConfirming] = useState<"resign" | "draw" | null>(null);
    if (drawOffer === "received" && draw) return <ControlPrompt text="Draw offered" yes="Accept" no="Decline" onYes={draw} onNo={declineDraw}/>;
    if (claimCountdown !== null) return <div className="flex flex-wrap items-center justify-end gap-2 text-xs font-bold landscape:justify-start">
        <p role="status">Opponent disconnected</p>
        <button onClick={claimWin} disabled={claimCountdown > 0}
            className="rounded-lg bg-white px-2 py-1.5 text-slate-900 enabled:hover:cursor-pointer enabled:hover:bg-slate-200 disabled:opacity-50">
            Claim win{claimCountdown > 0 && ` in ${claimCountdown}s`}
        </button>
    </div>;
    const confirmed = confirming === "resign" ? resign : draw;
    if (confirming && confirmed) return <ControlPrompt text={confirming === "resign" ? resignLabel : "Agree to a draw?"} yes="Yes" no="No"
        onYes={confirmed} onNo={() => setConfirming(null)}/>;
    return <div className="ml-auto flex items-center gap-2 landscape:max-md:ml-0">
        {drawOffer === "sent"
            ? <p className="text-xs text-slate-400">Draw offered</p>
            : draw && <IconButton label={chessContext.isMultiplayer ? "Offer draw" : "Draw"} tooltipPosition="bottom-full mb-1"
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
        // this player's own offer may be from before reloading the page
        WaitFor(`${getGamePath()}/rematch/${getSide(chessContext.isHosting)}`).then(() => {
            if (!hasLeft) setRematch(true);
        });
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
            // take turns being White against the computer
            const isBlackNext = !isLocalGame() && chessContext.color === Color.WHITE;
            chessContext = {...chessContext, color: isBlackNext ? Color.BLACK : Color.WHITE};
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
            leaveRoom();
            setSelected("SelectGamemode");
        }
    }
}

/* Lets the opponent know, and resigns if the game is still going */
function leaveRoom(){
    sessionStorage.removeItem(ONLINE_GAME_KEY);
    if (!game.isOver) SetOnce(`${getGamePath()}/result`, {reason: "resignation", winner: getColorName(-chessContext.color)});
    const side = getSide(chessContext.isHosting);
    UPDATE(getRoomPath(), {
        // withdraw any rematch offer
        [`games/${gameNumber}/rematch/${side}`]: null,
        [`left/${side}`]: 1
    });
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
function GameOverPanel({result, buttonLabel, isWaiting, playAgain, leave, review}: GameOver & {review?: Review | null}){
    return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
        className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-2 landscape:flex-col landscape:items-stretch">
        <div className={review ? "flex w-full items-center justify-between gap-2 landscape:flex-col-reverse" : ""}>
            <div className="landscape:text-center">
                <p role="status" className="text-base leading-tight max-[360px]:text-sm max-[360px]:leading-tight font-bold text-white">{result}</p>
                <SeriesScore/>
            </div>
            {review && <StepButtons {...review}/>}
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
    return <div className="absolute inset-0 z-20 flex items-center justify-center">
        <div className="flex gap-2 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl sm:gap-3 sm:p-4">
            <PromotionOption name="Queen" promotionPiece={Piece.WHITE_QUEEN} UIContext={UIContext}/>
            <PromotionOption name="Rook" promotionPiece={Piece.WHITE_ROOK} UIContext={UIContext}/>
            <PromotionOption name="Bishop" promotionPiece={Piece.WHITE_BISHOP} UIContext={UIContext}/>
            <PromotionOption name="Knight" promotionPiece={Piece.WHITE_KNIGHT} UIContext={UIContext}/>
        </div>
    </div>
}

function PromotionOption({name, promotionPiece, UIContext}: {name: string, promotionPiece: number, UIContext: UIContext}){
    const promote = (): void => {
        promotionSelection = promotionPiece;
        UIContext.setShowPromotion(false);
    }
    return <button onClick={promote} aria-label={name}
        className="w-16 sm:w-24 2xl:w-32 rounded-lg bg-slate-400 p-1 outline-none transition-colors hover:cursor-pointer hover:bg-slate-300 focus-visible:bg-slate-300">
        <img src={`/chess/${getColorName(chessContext.color)}${name}.svg`} alt="" draggable={false} className="w-full"/>
    </button>
}

function pickupPiece(rank: number, file: number, showPromotion: boolean, showRestart: boolean) {
    if (showPromotion || showRestart || game.isOver || game.isLoading) return;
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
    if (Math.sign(pieceClicked) !== (isLocalGame() ? turnToMove : chessContext.color)) return;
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
    // receive and play the opponent's move (online or the computer)
    if (!isLocalGame()){
        await sendMove(move);
        if (!gameOver) await receiveMove(UIContext);
    } 
    // Local (the board stays put once the game is over)
    else if (!gameOver) {
        chessContext.color = -chessContext.color as Color;
        UIContext.setBottomColor(chessContext.color);
    }
}

/* Plays a move and returns whether it ended the game.
   Replayed moves already have their promotionSelection, so the player isn't asked for it again */
async function playMove(move: Move, UIContext: UIContext, isReplay: boolean = false): Promise<boolean> {
    const thisGame = game;
    const isIrreversible = Math.abs(move.piece) === Piece.WHITE_PAWN || move.capturedPiece !== Piece.EMPTY;
    // back to the current position, if either player was looking at an earlier one
    viewPosition(null, UIContext);
    // must come first, since it depends on the position before the move
    move.notation = getNotation(move);
    move.play(setCastlingRights, setEnPassant);
    turnToMove *= -1;
    lastMove = move;
    /* Promote pawns to another piece of the user's choosing */
    if (Math.abs(move.piece) === Piece.WHITE_PAWN && (move.toRank == 0 || move.toRank == 7)) {
        // Turn on the promotion window and wait for a selection
        if (Math.sign(move.piece) === chessContext.color && !isReplay) {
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
    recordPosition(move);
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
    const firstPlayer = isLocalGame() ? Color.WHITE : chessContext.color;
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
    const position = getPositionKey(turnToMove);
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

/* Database Communication */
async function sendMove(move: Move){
    // the computer is given the whole position when it's asked for a move
    if (chessContext.computerLevel) return;
    if (!chessContext.roomCode) throw new Error('Error sending move, room code is null');
    // The game ended before a promotion piece was picked, so the move was never finished
    if (Math.abs(move.piece) === Piece.WHITE_PAWN && (move.toRank === 0 || move.toRank === 7)) return;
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

type MoveRecord = {
    playedBy: string,
    move: string,
    promotionSelection?: number
};

/* Catches the board up with the moves already played, which there are none of unless this player is rejoining */
let movesLoaded: Promise<void> = Promise.resolve();
async function replayMoves(UIContext: UIContext) {
    const thisGame = game;
    thisGame.isLoading = true;
    const records = Object.values(await Load<MoveRecord[]>(`${getGamePath()}/moves`) ?? []);
    for (const record of records){
        // finished, or the player left the page
        if (thisGame.isOver) break;
        promotionSelection = record.promotionSelection ?? null;
        await playMove(algebraicNotationToMove(record.move), UIContext, true);
        moveNumber += 1;
        promotionSelection = null;
    }
    thisGame.isLoading = false;
}

/* The computer opponent, which thinks in a worker so that the page stays responsive */
let engine: Worker | null = null;
const MIN_THINKING_TIME = 500;  // ms, so that quick replies don't feel abrupt
async function getComputerMove(level: Level): Promise<MoveRecord> {
    const worker = engine;
    if (!worker) throw new Error("The computer's worker isn't running");
    const request: EngineRequest = {
        board, turnToMove, castlingRights, enPassant, level,
        seenPositions: [...game.positionCounts.keys()]
    };
    // never settles if the player leaves, which terminates the worker
    const reply = new Promise<EngineMove>((resolve, reject) => {
        worker.onmessage = ({data}: MessageEvent<EngineMove>) => resolve(data);
        worker.onerror = ({message}) => reject(new Error(`The computer failed to move: ${message}`));
    });
    worker.postMessage(request);
    const [{from, to, promotion}] = await Promise.all([reply, new Promise(resolve => setTimeout(resolve, MIN_THINKING_TIME))]);
    return {
        playedBy: getColorName(-chessContext.color),
        move: getAlgebraicNotation(...from) + getAlgebraicNotation(...to),
        promotionSelection: promotion
    };
}

/* Waits for the opponent's move, then plays it along with any premove */
async function receiveMove(UIContext: UIContext) {
    const thisGame = game;
    promotionSelection = null;
    // Wait to receive the opponent's response
    const opponentMovePath = `${getGamePath()}/moves/${moveNumber}`;
    const received = chessContext.computerLevel
        ? await getComputerMove(chessContext.computerLevel)
        : await WaitFor(opponentMovePath) as MoveRecord;
    if (thisGame.isOver) return;
    const receivedMove: Move = algebraicNotationToMove(received.move);
    promotionSelection = received.promotionSelection ?? null;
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
    if (isLocalGame()) chessContext.color = turnToMove as Color;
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

/* Black sees the board turned around, so both ranks and files are reversed.
   These convert between squares and where they are on screen, in either direction */
function getFlippedRank(rank: number) {
    return chessContext.color === Color.WHITE ? rank : 7 - rank;
}
function getFlippedFile(file: number) {
    return chessContext.color === Color.WHITE ? file : 7 - file;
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

/* The square closest to `to` that's on the same rank, file or diagonal as `from`, whichever direction is nearest.
   Arrows from a knight may also end where it could jump to */
function snapToLine(from: Square, to: Square): Square {
    const ranks = to.rank - from.rank, files = to.file - from.file;
    const longer = Math.max(Math.abs(ranks), Math.abs(files)), shorter = Math.min(Math.abs(ranks), Math.abs(files));
    const shownBoard = viewedPosition === null ? board : game.positions[viewedPosition].board;
    if (longer === 2 && shorter === 1 && Math.abs(shownBoard[from.rank][from.file]) === Piece.WHITE_KNIGHT) return to;
    // under 22.5 degrees, it's closer to straight than to diagonal
    if (shorter < longer * Math.tan(Math.PI / 8)){
        return Math.abs(ranks) > Math.abs(files) ? {rank: to.rank, file: from.file} : {rank: from.rank, file: to.file};
    }
    const alongDiagonal = (length: number) => ({
        rank: from.rank + length * Math.sign(ranks),
        file: from.file + length * Math.sign(files)
    });
    // don't go past the edge of the board
    let length = Math.round((longer + shorter) / 2);
    while (!isInBounds(alongDiagonal(length).rank, alongDiagonal(length).file)) length--;
    return alongDiagonal(length);
}
function isSquare({from, to}: Annotation): boolean {
    return from.rank === to.rank && from.file === to.file;
}
/* Drawing the same thing again removes it */
function toggleAnnotation(annotation: Annotation){
    const isSame = ({from, to}: Annotation) => isSquare({from, to: annotation.from}) && isSquare({from: to, to: annotation.to});
    const others = annotations.filter(existing => !isSame(existing));
    annotations = others.length < annotations.length ? others : [...annotations, annotation];
}

/* Rendering */
function isLightSquare({rank, file}: Square): boolean {
    return (rank + file) % 2 === 0;
}
function fillSquare({rank, file}: Square, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(getFlippedFile(file) * TILE_SIZE, getFlippedRank(rank) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
}
function renderArrow({from, to}: Annotation) {
    const getCenter = ({rank, file}: Square) => [(getFlippedFile(file) + 0.5) * TILE_SIZE, (getFlippedRank(rank) + 0.5) * TILE_SIZE];
    const [fromX, fromY] = getCenter(from), [toX, toY] = getCenter(to);
    const length = Math.hypot(toX - fromX, toY - fromY);
    const start = 0.3 * TILE_SIZE, neck = length - 0.35 * TILE_SIZE;
    const halfWidth = 0.09 * TILE_SIZE, halfHead = 0.24 * TILE_SIZE;
    // draw it pointing right, as one shape so that the see-through parts don't overlap
    ctx.save();
    ctx.translate(fromX, fromY);
    ctx.rotate(Math.atan2(toY - fromY, toX - fromX));
    ctx.beginPath();
    ctx.moveTo(start, -halfWidth);
    ctx.lineTo(neck, -halfWidth);
    ctx.lineTo(neck, -halfHead);
    ctx.lineTo(length, 0);
    ctx.lineTo(neck, halfHead);
    ctx.lineTo(neck, halfWidth);
    ctx.lineTo(start, halfWidth);
    ctx.closePath();
    ctx.fillStyle = ANNOTATION_COLOR;
    ctx.fill();
    ctx.restore();
}

/* The pieces that a move slides, and where from and to */
function getSlides(move: Move): Annotation[] {
    const {fromRank, fromFile, toRank, toFile} = move;
    const slides = [{from: {rank: fromRank, file: fromFile}, to: {rank: toRank, file: toFile}}];
    // the rook jumps over to the other side of the king
    if (move.isCastle){
        const isKingside = toFile > fromFile;
        slides.push({from: {rank: fromRank, file: isKingside ? 7 : 0}, to: {rank: toRank, file: isKingside ? 5 : 3}});
    }
    return slides;
}

function render() {
    if (!ctx) throw new Error(`Couldn't find the canvas ctx on render() invokation`);
    // Past positions only have their pieces and the move that led to them
    const past = viewedPosition === null ? null : game.positions[viewedPosition];
    // Sliding pieces are drawn over the board from before their move, so that a captured piece is there until it's reached
    if (slide && (heldPiece.isHolding || performance.now() - slide.startTime >= SLIDE_TIME)) slide = null;
    const slidingMove = slide && game.positions[slide.position].move;
    const slides = slidingMove ? getSlides(slidingMove) : [];
    const shownBoard = slide ? game.positions[slide.position - 1].board : past?.board ?? board;
    const shownMove = past ? past.move : lastMove;
    const shownPremove = past || slide ? null : premove;
    // Render the squares
    for (let rank = 0; rank <= 7; rank++) {
        for (let file = 0; file <= 7; file++) {
            fillSquare({rank, file}, isLightSquare({rank, file}) ? LIGHT_SQUARE_COLOR : DARK_SQUARE_COLOR);
        }
    }
    // Highlight the last move
    if (shownMove){
        fillSquare({rank: shownMove.fromRank, file: shownMove.fromFile}, LAST_MOVE_COLOR);
        fillSquare({rank: shownMove.toRank, file: shownMove.toFile}, LAST_MOVE_COLOR);
    }
    // Outline the squares highlighted by right clicking, so that arrows stand out on top of them
    ctx.strokeStyle = ANNOTATION_COLOR;
    ctx.lineWidth = 0.08 * TILE_SIZE;
    for (const {from} of annotations.filter(isSquare)){
        // lines are drawn centered, so inset by half to stay inside of the square
        const inset = ctx.lineWidth / 2;
        ctx.strokeRect(
            getFlippedFile(from.file) * TILE_SIZE + inset,
            getFlippedRank(from.rank) * TILE_SIZE + inset,
            TILE_SIZE - 2 * inset,
            TILE_SIZE - 2 * inset
        );
    }
    // Render static pieces
    for (let rank = 0; rank <= 7; rank++) {
        for (let file = 0; file <= 7; file++) {
            const piece = shownBoard[rank][file];
            // Ignore empty squares
            if (piece === Piece.EMPTY) continue;
            // Ignore sliding pieces
            if (slides.some(({from}) => from.rank === rank && from.file === file)) continue;
            // Ignore the held piece
            if (heldPiece.isHolding && heldPiece.rank == rank && heldPiece.file == file) continue;
            const pieceImage = pieceImages.get(piece)
            if (!pieceImage) throw new Error(`Could not get chess piece image for piece=${piece}`);
            // Ignore the piece a premove would land on
            if (shownPremove && shownPremove.toRank === rank && shownPremove.toFile === file) continue;
            // Render the piece (after playing a premove, if one exists)
            if (!shownPremove || shownPremove.fromFile !== file || shownPremove.fromRank !== rank){
                ctx.drawImage(
                    pieceImage, getFlippedFile(file) * TILE_SIZE, getFlippedRank(rank) * TILE_SIZE, TILE_SIZE, TILE_SIZE
                );
            }
        }
    }
    // Render sliding pieces
    if (slide){
        const time = (performance.now() - slide.startTime) / SLIDE_TIME;
        // speeds up, then slows down
        const eased = (1 - Math.cos(Math.PI * Math.min(1, time))) / 2;
        const progress = slide.isUndo ? 1 - eased : eased;
        const between = (start: number, end: number) => (start + (end - start) * progress) * TILE_SIZE;
        for (const {from, to} of slides){
            const pieceImage = pieceImages.get(shownBoard[from.rank][from.file]);
            if (!pieceImage) continue;
            ctx.drawImage(
                pieceImage,
                between(getFlippedFile(from.file), getFlippedFile(to.file)),
                between(getFlippedRank(from.rank), getFlippedRank(to.rank)),
                TILE_SIZE, TILE_SIZE
            );
        }
    }
    // Render premove
    if (shownPremove){
        fillSquare({rank: shownPremove.fromRank, file: shownPremove.fromFile}, PREMOVE_INDICATOR_COLOR);
        fillSquare({rank: shownPremove.toRank, file: shownPremove.toFile}, PREMOVE_INDICATOR_COLOR);
        // piece image
        const piece = shownBoard[shownPremove.fromRank][shownPremove.fromFile];
        if (piece === Piece.EMPTY){
            console.log(`Premove piece is Piece.EMPTY`);
            return;
        }
        const pieceImage = pieceImages.get(piece);
        if (!pieceImage) throw new Error(`Could not get chess piece image for premove of piece=${piece}`);
        ctx.drawImage(
            pieceImage, getFlippedFile(shownPremove.toFile) * TILE_SIZE, getFlippedRank(shownPremove.toRank) * TILE_SIZE, TILE_SIZE, TILE_SIZE
        );
    }
    // Render move indicators: a dot on empty squares, or a ring around a piece
    ctx.fillStyle = ctx.strokeStyle = MOVE_INDICATOR_COLOR;
    ctx.lineWidth = 0.08 * TILE_SIZE;
    for (const {toRank, toFile} of moveIndicators) {
        const isOccupied = board[toRank][toFile] !== Piece.EMPTY;
        ctx.beginPath();
        ctx.arc(
            (getFlippedFile(toFile) + 0.5) * TILE_SIZE,
            (getFlippedRank(toRank) + 0.5) * TILE_SIZE,
            (isOccupied ? 0.42 : 0.15) * TILE_SIZE,
            0,
            2 * Math.PI
        );
        if (isOccupied) ctx.stroke();
        else ctx.fill();
    }
    // Render rank numbers down the left edge and file letters along the bottom
    const fontSize = Math.trunc(TILE_SIZE/5);
    ctx.font = `bold ${fontSize}px "Roboto Mono", sans-serif`;
    const padding = 0.07 * TILE_SIZE;
    for (let i = 0; i <= 7; i++) {
        const [file, rank] = getAlgebraicNotation(getFlippedRank(i), getFlippedFile(i));
        // each label uses the opposite square color
        const getLabelColor = (row: number, column: number) =>
            isLightSquare({rank: getFlippedRank(row), file: getFlippedFile(column)}) ? DARK_SQUARE_COLOR : LIGHT_SQUARE_COLOR;
        ctx.fillStyle = getLabelColor(i, 0);
        ctx.fillText(rank, padding, i * TILE_SIZE + fontSize + 0.02 * TILE_SIZE);
        ctx.fillStyle = getLabelColor(7, i);
        ctx.fillText(file, (i + 1) * TILE_SIZE - ctx.measureText(file).width - padding, 8 * TILE_SIZE - padding);
    }
    // Render arrows, including the one being drawn
    for (const annotation of drawing ? [...annotations, drawing] : annotations){
        if (!isSquare(annotation)) renderArrow(annotation);
    }
    // Render the piece held
    if (heldPiece.isHolding) {
        const heldPieceImage: HTMLImageElement = pieceImages.get(board[heldPiece.rank][heldPiece.file])!;
        ctx.drawImage(heldPieceImage, heldPiece.x, heldPiece.y, TILE_SIZE, TILE_SIZE);
    }
}