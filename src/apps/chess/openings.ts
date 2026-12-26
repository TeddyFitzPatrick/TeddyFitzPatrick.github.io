/* Names the opening being played, from the list in openings.json */
import { Piece } from "./consts.ts";
import openings from "./openings.json";

const BACK_RANK = [
    Piece.WHITE_ROOK, Piece.WHITE_KNIGHT, Piece.WHITE_BISHOP, Piece.WHITE_QUEEN,
    Piece.WHITE_KING, Piece.WHITE_BISHOP, Piece.WHITE_KNIGHT, Piece.WHITE_ROOK
];

/* The board after moves like "e2e4 e7e5". Doesn't handle en passant or promotion, which no opening listed has */
function getBoardAfter(moves: string[]): number[][] {
    const board: number[][] = [
        BACK_RANK.map(piece => -piece),
        Array(8).fill(Piece.BLACK_PAWN),
        ...Array.from({length: 4}, () => Array(8).fill(Piece.EMPTY)),
        Array(8).fill(Piece.WHITE_PAWN),
        [...BACK_RANK]
    ];
    const movePiece = (fromRank: number, fromFile: number, toRank: number, toFile: number) => {
        board[toRank][toFile] = board[fromRank][fromFile];
        board[fromRank][fromFile] = Piece.EMPTY;
    }
    for (const move of moves){
        const [fromFile, toFile] = [move[0], move[2]].map(file => "abcdefgh".indexOf(file));
        const [fromRank, toRank] = [move[1], move[3]].map(rank => 8 - +rank);
        const isCastle = Math.abs(board[fromRank][fromFile]) === Piece.WHITE_KING && Math.abs(toFile - fromFile) === 2;
        movePiece(fromRank, fromFile, toRank, toFile);
        if (isCastle) movePiece(fromRank, toFile > fromFile ? 7 : 0, toRank, toFile > fromFile ? 5 : 3);
    }
    return board;
}

const getKey = (board: number[][], moveCount: number) => `${board}|${moveCount % 2}`;

// by position rather than by moves, since the same opening can be reached in different orders
const names = new Map(openings.map(({name, moves}) => {
    const moveList = moves.split(" ");
    return [getKey(getBoardAfter(moveList), moveList.length), name];
}));

/* The latest opening reached, given the board at the start of the game and after every move */
export function getOpening(boards: number[][][]): string | null {
    for (let moveCount = boards.length - 1; moveCount > 0; moveCount--){
        const name = names.get(getKey(boards[moveCount], moveCount));
        if (name) return name;
    }
    return null;
}
