/* Live game state, shared by Chess.tsx and move.ts. Imports are read-only, so reassign with the setters */
export let board: number[][];
export let castlingRights: number = 0b1111;  /* WK, WQ, BK, BQ */
export let enPassant: number = 0b0000_0000_0000_0000; /* (a5,b5,c5,d5_e5,f5,g5,h5_a4,b4,c4,d4_e4,f4,g4,h4) */

export function setBoard(newBoard: number[][]){
    board = newBoard;
}

export function setCastlingRights(newCastlingRights: number){
    castlingRights = newCastlingRights;
}

export function setEnPassant(newEnPassant: number){
    enPassant = newEnPassant;
}
