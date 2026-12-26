/* Kept apart from consts.ts, since workers can't load images */
function loadImage(src: string) {
    const img = new Image();
    img.src = src;
    return img;
}
export const pieceImages: Map<number, HTMLImageElement> = new Map([
    [1, loadImage("/chess/whitePawn.svg")],
    [-1, loadImage("/chess/blackPawn.svg")],
    [2, loadImage("/chess/whiteKnight.svg")],
    [-2, loadImage("/chess/blackKnight.svg")],
    [3, loadImage("/chess/whiteBishop.svg")],
    [-3, loadImage("/chess/blackBishop.svg")],
    [4, loadImage("/chess/whiteRook.svg")],
    [-4, loadImage("/chess/blackRook.svg")],
    [5, loadImage("/chess/whiteQueen.svg")],
    [-5, loadImage("/chess/blackQueen.svg")],
    [6, loadImage("/chess/whiteKing.svg")],
    [-6, loadImage("/chess/blackKing.svg")],
]);
