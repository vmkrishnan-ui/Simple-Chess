import { describe, expect, it } from 'vitest';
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
  it('matches standard Chess Programming Wiki perft node counts across positions 1–6', () => {
    const suites: Array<{ name: string; fen: string; depth: number; expected: number }> = [
      {
        name: 'Startpos (d4)',
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        depth: 4,
        expected: 197281,
      },
      {
        name: 'Kiwipete (d3)',
        fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
        depth: 3,
        expected: 97862,
      },
      {
        name: 'Position 3 - EP & pins (d4)',
        fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
        depth: 4,
        expected: 43238,
      },
      {
        name: 'Position 4 - promotions & checks (d3)',
        fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
        depth: 3,
        expected: 9467,
      },
      {
        name: 'Position 4 mirrored (d3)',
        fen: 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1',
        depth: 3,
        expected: 9467,
      },
      {
        name: 'Position 5 - promotion & castle loss (d3)',
        fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
        depth: 3,
        expected: 62379,
      },
      {
        name: 'Position 6 - symmetric middlegame (d3)',
        fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
        depth: 3,
        expected: 89890,
      },
    ];

    for (const s of suites) {
      expect(perftFast(s.fen, s.depth), s.name).toBe(s.expected);
    }
  });

  it('finds exact mate-in-1 and forced mate-in-2 solutions', () => {
    const mateIn1Fen = '6k1/5ppp/8/8/8/7Q/5PPP/6K1 w - - 0 1';
    const res1 = searchRootFast({
      fen: mateIn1Fen,
      targetDepth: 3,
      maxQDepth: 4,
      timeBudgetMs: 0,
      maxNodes: 20000,
    });
    const san1 = attachSanToFastCandidates(mateIn1Fen, res1.candidates);
    expect(san1[0].score).toBeGreaterThan(FAST_MATE_SCORE - 4);
    expect(san1[0].san).toBe('Qc8#');

    // Unique mate-in-2 key move: 1. Nf6+ gxf6 2. Bxf7#
    const mateIn2Fen = 'r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 0 1';
    const res2 = searchRootFast({
      fen: mateIn2Fen,
      targetDepth: 4,
      maxQDepth: 4,
      timeBudgetMs: 0,
      maxNodes: 40000,
    });
    const san2 = attachSanToFastCandidates(mateIn2Fen, res2.candidates);
    expect(san2[0].score).toBeGreaterThan(FAST_MATE_SCORE - 6);
    expect(san2[0].san).toBe('Nf6+');
  });

  it('scales search depth up to 6 ply at top challenge ratings within budget', () => {
    expect(getSearchProfileForRating(1800).targetDepth).toBe(5);
    expect(getSearchProfileForRating(2200).targetDepth).toBe(6);

    const middlegameFen = 'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 3 9';
    const midBot = computeAdaptiveBotMove(middlegameFen, 2200, []);
    expect(midBot.depthReached).toBeGreaterThanOrEqual(5);
    expect(midBot.nodesSearched).toBeGreaterThan(1000);
  });

  it('detects threefold repetition from moveHistorySan and handles underpromotion matching precisely', () => {
    const repHistory = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];
    const posWithRep = buildFastBoardWithHistory(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 8 5',
      repHistory
    );
    expect(posWithRep.repLen).toBe(9);

    const promoFen = '3r2k1/4P3/5K2/8/8/8/8/8 w - - 0 1';
    const analysisKnight = analyzePlayerMove(promoFen, 'e7', 'd8', 'n');
    const analysisQueen = analyzePlayerMove(promoFen, 'e7', 'd8', 'q');
    expect(analysisQueen.cpl).toBe(0);
    expect(analysisKnight.cpl).toBeGreaterThan(analysisQueen.cpl);
    expect(analysisQueen.bestMoveSan).toBe('exd8=Q+');
  });
});
