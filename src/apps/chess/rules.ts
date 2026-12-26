/* The rules of chess, acting on the board in gameState.ts. Shared by the page and the computer's worker */
import { pieceMovements, Color, Piece } from "./consts.ts";
import { board, castlingRights, enPassant, setCastlingRights, setEnPassant } from "./gameState.ts";
import { Move } from "./move.ts";

export function getAllLegalMoves(color: number): Move[] {
    return board.flatMap((row, rank) => row.flatMap((piece, file) => Math.sign(piece) === color ? getLegalMoves(rank, file) : []));
}

export function getLegalMoves(fromRank: number, fromFile: number) {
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
export function getPseudoLegalMoves(fromRank: number, fromFile: number, isPremove = false) {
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
        if (isAttacked(r, f, color)) return false;
    }
    for (const [r, f] of emptySquares) {
        if (board[r][f] != Piece.EMPTY) return false;
    }
    return true;
}

export function isChecked(color: number){
    const kingPos = findPiece(color * Piece.WHITE_KING);
    return isAttacked(kingPos[0], kingPos[1], color);
}

/* Whether color's opponent attacks a square, found by looking outward from it for each kind of piece */
function isAttacked(rank: number, file: number, color: number) {
    const isEnemy = (r: number, f: number, type: number) => isInBounds(r, f) && board[r][f] === -color * type;
    // pawns attack toward color's side of the board
    if (isEnemy(rank - color, file - 1, Piece.WHITE_PAWN) || isEnemy(rank - color, file + 1, Piece.WHITE_PAWN)) return true;
    for (const type of [Piece.WHITE_KNIGHT, Piece.WHITE_KING]){
        for (const [dr, df] of pieceMovements[type]){
            if (isEnemy(rank + dr, file + df, type)) return true;
        }
    }
    for (const type of [Piece.WHITE_BISHOP, Piece.WHITE_ROOK]){
        for (const [dr, df] of pieceMovements[type]){
            let r = rank + dr, f = file + df;
            while (isInBounds(r, f) && board[r][f] === Piece.EMPTY){
                r += dr;
                f += df;
            }
            // the first piece in this direction
            if (isEnemy(r, f, type) || isEnemy(r, f, Piece.WHITE_QUEEN)) return true;
        }
    }
    return false;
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

export function isInBounds(rank: number, file: number) {
    return rank >= 0 && rank <= 7 && file >= 0 && file <= 7;
}

/* Identifies a position for counting repetitions */
export function getPositionKey(turnToMove: number): string {
    // en passant only makes a position different if it can actually be played
    const canEnPassant = getAllLegalMoves(turnToMove).some(move => move.isEnPassant);
    return [board, turnToMove, castlingRights, canEnPassant ? enPassant : 0].join("|");
}
