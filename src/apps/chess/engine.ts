/* The computer opponent: a negamax search with alpha-beta pruning, using the board in gameState.ts */
import { Color, Piece, pieceValues } from "./consts.ts";
import { board, setBoard, setCastlingRights, setEnPassant } from "./gameState.ts";
import type { Move } from "./move.ts";
import { getAllLegalMoves, getPositionKey, getPseudoLegalMoves, isChecked } from "./rules.ts";

export type Level = "easy" | "medium" | "hard";
export type EngineRequest = {
    board: number[][],
    turnToMove: number,
    castlingRights: number,
    enPassant: number,
    level: Level,
    seenPositions: string[]  // earlier in the game, as keys from getPositionKey
};
export type EngineMove = {
    from: [rank: number, file: number],
    to: [rank: number, file: number],
    promotion?: number  // what a pawn becomes, as a white piece
};

type LevelSettings = {
    maxDepth: number,         // in moves by either player
    timeLimit: number,        // ms
    randomMoves: number,      // chance of playing any legal move
    finishesCaptures: boolean // look past maxDepth until there are no more captures
};
const LEVELS: Record<Level, LevelSettings> = {
    easy: {maxDepth: 1, timeLimit: Infinity, randomMoves: 0.25, finishesCaptures: false},
    medium: {maxDepth: 3, timeLimit: Infinity, randomMoves: 0, finishesCaptures: true},
    hard: {maxDepth: 20, timeLimit: 1_000, randomMoves: 0, finishesCaptures: true}
};

/* Scores are in hundredths of a pawn */
const MATE = 100_000;
const MAX_PLY = 40;
// varies the computer's play by choosing between moves that are nearly as good
const VARIETY = 12;
// promoting next move looks just as good as promoting now, so without this it can be put off
const PROMPT_PROMOTION = 50;

/* How good each square is for a piece, from White's side of the board */
const KING_ENDGAME = 7;
const SQUARE_VALUES: Record<number, number[][]> = {
    [Piece.WHITE_PAWN]: [
        [  0,  0,  0,  0,  0,  0,  0,  0],
        [ 50, 50, 50, 50, 50, 50, 50, 50],
        [ 10, 10, 20, 30, 30, 20, 10, 10],
        [  5,  5, 10, 25, 25, 10,  5,  5],
        [  0,  0,  0, 20, 20,  0,  0,  0],
        [  5, -5,-10,  0,  0,-10, -5,  5],
        [  5, 10, 10,-20,-20, 10, 10,  5],
        [  0,  0,  0,  0,  0,  0,  0,  0]
    ],
    [Piece.WHITE_KNIGHT]: [
        [-50,-40,-30,-30,-30,-30,-40,-50],
        [-40,-20,  0,  0,  0,  0,-20,-40],
        [-30,  0, 10, 15, 15, 10,  0,-30],
        [-30,  5, 15, 20, 20, 15,  5,-30],
        [-30,  0, 15, 20, 20, 15,  0,-30],
        [-30,  5, 10, 15, 15, 10,  5,-30],
        [-40,-20,  0,  5,  5,  0,-20,-40],
        [-50,-40,-30,-30,-30,-30,-40,-50]
    ],
    [Piece.WHITE_BISHOP]: [
        [-20,-10,-10,-10,-10,-10,-10,-20],
        [-10,  0,  0,  0,  0,  0,  0,-10],
        [-10,  0,  5, 10, 10,  5,  0,-10],
        [-10,  5,  5, 10, 10,  5,  5,-10],
        [-10,  0, 10, 10, 10, 10,  0,-10],
        [-10, 10, 10, 10, 10, 10, 10,-10],
        [-10,  5,  0,  0,  0,  0,  5,-10],
        [-20,-10,-10,-10,-10,-10,-10,-20]
    ],
    [Piece.WHITE_ROOK]: [
        [  0,  0,  0,  0,  0,  0,  0,  0],
        [  5, 10, 10, 10, 10, 10, 10,  5],
        [ -5,  0,  0,  0,  0,  0,  0, -5],
        [ -5,  0,  0,  0,  0,  0,  0, -5],
        [ -5,  0,  0,  0,  0,  0,  0, -5],
        [ -5,  0,  0,  0,  0,  0,  0, -5],
        [ -5,  0,  0,  0,  0,  0,  0, -5],
        [  0,  0,  0,  5,  5,  0,  0,  0]
    ],
    [Piece.WHITE_QUEEN]: [
        [-20,-10,-10, -5, -5,-10,-10,-20],
        [-10,  0,  0,  0,  0,  0,  0,-10],
        [-10,  0,  5,  5,  5,  5,  0,-10],
        [ -5,  0,  5,  5,  5,  5,  0, -5],
        [  0,  0,  5,  5,  5,  5,  0, -5],
        [-10,  5,  5,  5,  5,  5,  0,-10],
        [-10,  0,  5,  0,  0,  0,  0,-10],
        [-20,-10,-10, -5, -5,-10,-10,-20]
    ],
    [Piece.WHITE_KING]: [
        [-30,-40,-40,-50,-50,-40,-40,-30],
        [-30,-40,-40,-50,-50,-40,-40,-30],
        [-30,-40,-40,-50,-50,-40,-40,-30],
        [-30,-40,-40,-50,-50,-40,-40,-30],
        [-20,-30,-30,-40,-40,-30,-30,-20],
        [-10,-20,-20,-20,-20,-20,-20,-10],
        [ 20, 20,  0,  0,  0,  0, 20, 20],
        [ 20, 30, 10,  0,  0, 10, 30, 20]
    ],
    [KING_ENDGAME]: [
        [-50,-40,-30,-20,-20,-30,-40,-50],
        [-30,-20,-10,  0,  0,-10,-20,-30],
        [-30,-10, 20, 30, 30, 20,-10,-30],
        [-30,-10, 30, 40, 40, 30,-10,-30],
        [-30,-10, 30, 40, 40, 30,-10,-30],
        [-30,-10, 20, 30, 30, 20,-10,-30],
        [-30,-30,  0,  0,  0,  0,-30,-30],
        [-50,-30,-30,-30,-30,-30,-30,-50]
    ]
};
// indexed by piece type. Kings are always on the board, so they don't need one
const VALUES = [0, 1, 2, 3, 4, 5].map(type => 100 * (pieceValues.get(type) ?? 0)).concat(0);

/* A move along with the piece a pawn becomes, which Move leaves for its caller to handle */
type Candidate = {move: Move, promotion?: number};
const PROMOTIONS = [Piece.WHITE_QUEEN, Piece.WHITE_KNIGHT, Piece.WHITE_ROOK, Piece.WHITE_BISHOP];
export function getCandidates(moves: Move[]): Candidate[] {
    return moves.flatMap((move): Candidate[] => {
        const isPromotion = Math.abs(move.piece) === Piece.WHITE_PAWN && (move.toRank === 0 || move.toRank === 7);
        return isPromotion ? PROMOTIONS.map(promotion => ({move, promotion})) : [{move}];
    });
}
export function play({move, promotion}: Candidate){
    move.play(setCastlingRights, setEnPassant);
    if (promotion) board[move.toRank][move.toFile] = Math.sign(move.piece) * promotion;
}
export function undo({move}: Candidate){
    move.undo(setCastlingRights, setEnPassant);
}

/* How good the position is for the player to move, without looking ahead */
function evaluate(turnToMove: number): number {
    let score = 0;
    let hasQueens = false;
    const kings: [piece: number, rank: number, file: number][] = [];
    const getSquareValue = (type: number, color: number, rank: number, file: number) =>
        SQUARE_VALUES[type][color === Color.WHITE ? rank : 7 - rank][file];
    for (let rank = 0; rank <= 7; rank++){
        for (let file = 0; file <= 7; file++){
            const piece = board[rank][file];
            if (piece === Piece.EMPTY) continue;
            const type = Math.abs(piece), color = Math.sign(piece);
            if (type === Piece.WHITE_KING){
                kings.push([piece, rank, file]);
                continue;
            }
            if (type === Piece.WHITE_QUEEN) hasQueens = true;
            score += color * (VALUES[type] + getSquareValue(type, color, rank, file));
        }
    }
    // kings hide until the queens are gone
    for (const [piece, rank, file] of kings){
        const color = Math.sign(piece);
        score += color * getSquareValue(hasQueens ? Piece.WHITE_KING : KING_ENDGAME, color, rank, file);
    }
    return turnToMove * score;
}

/* Likely good moves first, which lets the search skip more: valuable captures by cheap pieces, and promotions */
function getPriority({move, promotion}: Candidate): number {
    const captured = move.isEnPassant ? Piece.WHITE_PAWN : Math.abs(move.capturedPiece);
    return (captured ? 10 * VALUES[captured] - Math.abs(move.piece) : 0) + (promotion ? 10 * VALUES[promotion] : 0);
}
function getOrderedCandidates(turnToMove: number, onlyCaptures: boolean): Candidate[] {
    const moves = board.flatMap((row, rank) => row.flatMap((piece, file) =>
        Math.sign(piece) === turnToMove ? getPseudoLegalMoves(rank, file) : []));
    return getCandidates(moves)
        .map(candidate => ({candidate, priority: getPriority(candidate)}))
        .filter(({priority}) => !onlyCaptures || priority > 0)
        .sort((a, b) => b.priority - a.priority)
        .map(({candidate}) => candidate);
}

let deadline = Infinity;
let isOutOfTime = false;
let nodes = 0;
function checkTime(): boolean {
    if ((++nodes & 255) === 0 && performance.now() >= deadline) isOutOfTime = true;
    return isOutOfTime;
}

/* The best score the player to move can force. Scores outside of alpha to beta don't need to be exact.
   Meaningless once out of time, but the board is always put back */
function search(turnToMove: number, depth: number, ply: number, alpha: number, beta: number, finishesCaptures: boolean): number {
    if (checkTime()) return 0;
    const inCheck = isChecked(turnToMove);
    // don't stop while in check, since it could be checkmate
    if (depth <= 0 && inCheck && ply < MAX_PLY) depth = 1;
    if (depth <= 0) return finishesCaptures ? searchCaptures(turnToMove, alpha, beta) : evaluate(turnToMove);
    let hasLegalMove = false;
    for (const candidate of getOrderedCandidates(turnToMove, false)){
        play(candidate);
        if (isChecked(turnToMove)){
            undo(candidate);
            continue;
        }
        hasLegalMove = true;
        const score = -search(-turnToMove, depth - 1, ply + 1, -beta, -alpha, finishesCaptures);
        undo(candidate);
        if (isOutOfTime) return 0;
        if (score >= beta) return score;
        if (score > alpha) alpha = score;
    }
    // sooner checkmates score higher
    if (!hasLegalMove) return inCheck ? ply - MATE : 0;
    return alpha;
}

/* Plays out captures, so that the position isn't judged halfway through a trade */
function searchCaptures(turnToMove: number, alpha: number, beta: number): number {
    if (checkTime()) return 0;
    // capturing is optional
    const current = evaluate(turnToMove);
    if (current >= beta) return current;
    if (current > alpha) alpha = current;
    for (const candidate of getOrderedCandidates(turnToMove, true)){
        play(candidate);
        if (isChecked(turnToMove)){
            undo(candidate);
            continue;
        }
        const score = -searchCaptures(-turnToMove, -beta, -alpha);
        undo(candidate);
        if (isOutOfTime) return 0;
        if (score >= beta) return score;
        if (score > alpha) alpha = score;
    }
    return alpha;
}

/* The position must have a legal move */
export function findMove(request: EngineRequest): EngineMove {
    const {turnToMove, level, seenPositions} = request;
    const {maxDepth, timeLimit, randomMoves, finishesCaptures} = LEVELS[level];
    setBoard(request.board);
    setCastlingRights(request.castlingRights);
    setEnPassant(request.enPassant);
    deadline = performance.now() + timeLimit;
    isOutOfTime = false;

    const seen = new Set(seenPositions);
    let options = getCandidates(getAllLegalMoves(turnToMove)).map(candidate => {
        play(candidate);
        const isRepeat = seen.has(getPositionKey(-turnToMove));
        undo(candidate);
        // whole numbers, since a rounding error could make a worse move look like an improvement
        const bonus = Math.floor(Math.random() * VARIETY) + (candidate.promotion ? PROMPT_PROMOTION : 0);
        return {candidate, isRepeat, bonus};
    });
    if (options.length === 0) throw new Error("The computer has no legal moves");
    options.sort((a, b) => getPriority(b.candidate) - getPriority(a.candidate));

    let best = options[0];
    if (Math.random() < randomMoves) best = options[Math.floor(Math.random() * options.length)];
    else for (let depth = 1; depth <= maxDepth; depth++){
        let alpha = -Infinity;
        let bestAtDepth = best;
        for (const option of options){
            const {candidate, isRepeat, bonus} = option;
            play(candidate);
            // going back to an earlier position leads to a draw
            const score = isRepeat ? 0 : bonus - search(-turnToMove, depth - 1, 1, -Infinity, bonus - alpha, finishesCaptures);
            undo(candidate);
            if (isOutOfTime) break;
            if (score > alpha){
                alpha = score;
                bestAtDepth = option;
            }
        }
        // the previous best goes first, so anything that beat it before time ran out is still an improvement
        best = bestAtDepth;
        // out of time, or there's a forced checkmate either way
        if (isOutOfTime || Math.abs(alpha) > MATE - 1_000) break;
        options = [best, ...options.filter(option => option !== best)];
    }
    const {move, promotion} = best.candidate;
    return {from: [move.fromRank, move.fromFile], to: [move.toRank, move.toFile], promotion};
}
