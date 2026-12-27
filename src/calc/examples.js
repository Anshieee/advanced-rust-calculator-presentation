/* One-click examples for every mode. `run(calc)` drives the real state machine,
 * so each example leaves the calculator exactly as if the keys had been pressed.
 * Titles live in src/i18n.js under the key `ex.<id>`. */
const calc = (id, mode, expr) => ({ id, preview: expr, run: (c) => c.exampleCalc(mode, expr) });

export const MODE_ORDER = ['COMP', 'CMPLX', 'EQN', 'MAT', 'TABLE', 'STAT'];
export const MODE_LABEL = { COMP: 'COMP', CMPLX: 'CMPLX', EQN: 'EQN', MAT: 'MATRIX', TABLE: 'TABLE', STAT: 'STAT' };

const MAT_A = [[1, 2], [3, 4]];
const MAT_B = [[0, 1], [1, 0]];
const MAT_C = [[1, 2, 3], [1, 2, 3], [1, 2, 3]];

export const EXAMPLES = {
  COMP: [
    calc('comp1', 'COMP', 'sin(30)+cos(60)'),
    calc('comp2', 'COMP', '2⁄3+1⁄4'),
    calc('comp3', 'COMP', '10!÷(5nCr2)'),
    calc('comp4', 'COMP', 'cos(45)'),
    calc('comp5', 'COMP', '1÷0'),
    calc('comp6', 'COMP', '3+×2'),
  ],
  CMPLX: [
    calc('cmplx1', 'CMPLX', '(3+4i)×(1−2i)'),
    calc('cmplx2', 'CMPLX', 'Abs(3+4i)'),
    calc('cmplx3', 'CMPLX', '√(−4)'),
    calc('cmplx4', 'CMPLX', '(1+i)^4'),
  ],
  EQN: [
    { id: 'eqn1', preview: 'x²−3x+2=0', run: (c) => c.exampleEqn('quad', [1, -3, 2]) },
    { id: 'eqn2', preview: 'x²+2x+5=0', run: (c) => c.exampleEqn('quad', [1, 2, 5]) },
    { id: 'eqn3', preview: 'x+y=3 · x−y=1', run: (c) => c.exampleEqn('lin2', [1, 1, 3, 1, -1, 1]) },
    { id: 'eqn4', preview: '3 × 3', run: (c) => c.exampleEqn('lin3', [1, 1, 1, 6, 0, 2, 5, -4, 2, 5, -1, 27]) },
    { id: 'eqn5', preview: 'x³−6x²+11x−6=0', run: (c) => c.exampleEqn('cubic', [1, -6, 11, -6]) },
  ],
  MAT: [
    { id: 'mat1', preview: 'Det(MatA)', run: (c) => c.exampleMatrix({ A: MAT_A }, 'Det(MatA)') },
    { id: 'mat2', preview: 'MatA×MatB', run: (c) => c.exampleMatrix({ A: MAT_A, B: MAT_B }, 'MatA×MatB') },
    { id: 'mat3', preview: 'MatA⁻¹', run: (c) => c.exampleMatrix({ A: MAT_A }, 'MatA⁻¹') },
    { id: 'mat4', preview: 'MatA+MatC', run: (c) => c.exampleMatrix({ A: MAT_A, C: MAT_C }, 'MatA+MatC') },
  ],
  TABLE: [
    { id: 'table1', preview: 'X²−2X+1', run: (c) => c.exampleTable('X²−2X+1', -2, 4, 1) },
    { id: 'table2', preview: 'sin(X)', run: (c) => c.exampleTable('sin(X)', 0, 180, 30) },
    { id: 'table3', preview: '1÷X', run: (c) => c.exampleTable('1÷X', -2, 2, 1) },
  ],
  STAT: [
    { id: 'stat1', preview: '2 4 4 4 5 5 7 9 → σx', run: (c) => c.exampleStat('1var', [2, 4, 4, 4, 5, 5, 7, 9], [], 'σx') },
    { id: 'stat2', preview: 'A+BX → ŷ(6)', run: (c) => c.exampleStat('linear', [1, 2, 3, 4, 5], [2, 4.1, 5.9, 8.2, 9.8], 'ŷ(6)') },
  ],
};
