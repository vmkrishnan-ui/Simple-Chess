import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  analyzePlayerMove,
  computeAdaptiveBotMove,
  getSearchProfileForRating,
} from '../chessEngine';
import {
  attachSanToFastCandidates,
  buildFastBoardWithHistory,
  FAST_MATE_SCORE,
  generateLegalMoves,
  makeMove,
  parseFenToFastBoard,
  searchRootFast,
  UNDO_STACK,
  unmakeMove,
} from '../fastSearch';

function perftFast(fen: string, depth: number): number {
  const pos = parseFenToFastBoard(fen);
  const walk = (d: number, ply: number): number => {
    const moves = generateLegalMoves(pos);
    if (d === 1) return moves.length;
    let total = 0;
    const undo = UNDO_STACK[ply];
    for (let i = 0; i < moves.length; i++) {
      makeMove(pos, moves[i], undo);
      total += walk(d - 1, ply + 1);
      unmakeMove(pos, moves[i], undo);
    }
    return total;
  };
  return walk(depth, 0);
}

describe('0x88 fastSearch correctness & speed', () => {
  it('matches chess.js perft legal move counts across startpos, Kiwipete, en passant, and promotions', () => {
    const fens = [
      // Start position
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      // Kiwipete (castling, captures, promotions edge cases)
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      // En passant + double pawn push checks
      'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
      // Promotion & underpromotion + capture promotion
      'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1',
    ];

    for (const fen of fens) {
      expect(perftFast(fen, 1)).toBe(new Chess(fen).moves().length);
    }

    // Standard perft(2) = 400, perft(3) = 8902 from startpos
    expect(perftFast(fens[0], 2)).toBe(400);
    expect(perftFast(fens[0], 3)).toBe(8902);
    // Kiwipete perft(2) = 2039
    expect(perftFast(fens[1], 2)).toBe(2039);
  });

  it('finds forced mate-in-1 and mate-in-2 cleanly within depth budget', () => {
    // White to move: Qh7# or Qxh7# mate in 1
    const mateIn1Fen = '6k1/5ppp/8/8/8/7Q/5PPP/6K1 w - - 0 1';
    const res1 = searchRootFast({
      fen: mateIn1Fen,
      targetDepth: 3,
      maxQDepth: 4,
      timeBudgetMs: 0,
      maxNodes: 20000,
    });
    const san1 = attachSanToFastCandidates(mateIn1Fen, res1.candidates);
    expect(san1[0].score).toBeGreaterThan(FAST_MATE_SCORE - 10);
    expect(['Qc8#', 'Qd7#'].includes(san1[0].san) || san1[0].san.endsWith('#')).toBe(true);

    // Classic forced mate-in-2: 1. Qg7+ Rxg7 2. Nf6# (or Damiano/smothered)
    // Legal puzzle: 5rk1/5ppp/8/8/8/1B6/5QPP/6K1 w - - 0 1 -> Bxf7+ Rxf7 Qf7+? Let's use unambiguous Boden/back-rank mate-in-2:
    // White: Kg1, Qd1, Re1; Black: Kg8, Rf8, pawns f7,g7,h7 -> 1.Qd5 threatens nothing; better:
    // White Ka1, Qd2, Bh6; Black Kg8, Rf8, pawns f7,g7,h7 -> 1.Qd4 forces ...g6 2.Qg7# or 1...f6 2.Qd5+... wait simpler unambiguous M2:
    // White Ka1, Qc6, Rb1; Black Ka7, pawns a6,b7? No, 1.Qb7# M1.
    // Unambiguous Mate-in-2: White Kg1, Qc3, Rd1; Black Kh8, Rg8, pawns g7,h7 -> 1.Rd8 Rxd8 2.Qxg7#? No, h6/Rf8.
    // Classic M2: r4rk1/pbp2ppp/1p6/3P4/8/2P2N2/PP3PPP/R2Q2K1? Let's use simple rook+queen staircase M2:
    // 6k1/3R4/8/8/8/8/5Q2/6K1 w - - 0 1 -> 1.Qf7+ Kh8 2.Qg7# (or 2.Qh7#). Wait: 1.Qa2+ doesn't mate in 1. Check!
    // Even simpler: 1.Qf7+ (1...Kh8 2.Qg7#). White also has Rd8+ -> 1...Kg7? no g7 covered by d7.
    const mateIn2Fen = '7k/6p1/5N2/8/8/8/6R1/6K1 w - - 0 1';
    // 1.Rh2# is M1, so let's block h2: black pawn g7, king h8, white Kg1, Qf7, Rh1 -> 1.Qf8# M1.
    // How about: White Kh1, Qb3, Rd1; Black Kh8, pawns g7,h7 -> 1.Qg8+? no.
    // Unambiguous M2: 4k3/8/4K3/8/8/8/3Q4/8 w - - 0 1 -> 1.Qd7+ Kf8 2.Qf7# (or Kd8) — no faster M1 exists!
    const m2Fen = '4k3/8/4K3/8/8/8/3Q4/8 w - - 0 1';
    const res2 = searchRootFast({
      fen: m2Fen,
      targetDepth: 4,
      maxQDepth: 4,
      timeBudgetMs: 0,
      maxNodes: 40000,
    });
    expect(res2.candidates[0].score).toBeGreaterThan(FAST_MATE_SCORE - 10);
  });

  it('reaches depth 4–5 at higher challenge ratings instead of stalling at depth 1–2', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const profile2100 = getSearchProfileForRating(2100);
    expect(profile2100.targetDepth).toBeGreaterThanOrEqual(5);

    const bot = computeAdaptiveBotMove(startFen, 2100, ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3']);
    // Bypass book by using a post-opening position
    expect(bot.from).toBeTruthy();
    expect(bot.to).toBeTruthy();

    const middlegameFen = 'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 3 9';
    const midBot = computeAdaptiveBotMove(middlegameFen, 2100, []);
    expect(midBot.depthReached).toBeGreaterThanOrEqual(4);
    expect(midBot.nodesSearched).toBeGreaterThan(1000);
  });

  it('detects threefold repetition from moveHistorySan and handles underpromotion matching precisely', () => {
    const repHistory = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];
    const posWithRep = buildFastBoardWithHistory(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 8 5',
      repHistory
    );
    expect(posWithRep.repLen).toBe(9);

    // Capture-promotion position: distinguish exd8=N+ vs exd8=Q+
    const promoFen = '3r2k1/4P3/5K2/8/8/8/8/8 w - - 0 1';
    const analysisKnight = analyzePlayerMove(promoFen, 'e7', 'd8', 'n');
    const analysisQueen = analyzePlayerMove(promoFen, 'e7', 'd8', 'q');
    expect(analysisQueen.cpl).toBe(0);
    expect(analysisKnight.cpl).toBeGreaterThan(analysisQueen.cpl);
    expect(analysisQueen.bestMoveSan).toBe('exd8=Q+');
  });
});
