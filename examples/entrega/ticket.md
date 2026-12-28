# Compra de exatamente R$ 100 paga frete

**Kind**: defect

## Problem

A loja anuncia frete grátis a partir de R$ 100, mas quem compra exatamente isso ainda paga R$ 15.

## Criteria

### S1: Frete grátis a partir de R$ 100 (P1)

**Acceptance Criteria**

1. WHEN a compra é de R$ 100 ou mais THEN the system SHALL cobrar frete `0`
2. WHEN a compra é menor que R$ 100 THEN the system SHALL cobrar frete `15`

## Cases

### case-1

- criterion: 1
- level: api
- action: chamar `frete(100)`
- expected: devolve `0`
- uses: frete
- old_code: fails

### case-2

- criterion: 2
- level: api
- action: chamar `frete(99.99)`
- expected: devolve `15`
- uses: frete

## Delivery

- title: Free shipping from R$ 100
- changes: An order of exactly R$ 100 no longer pays the R$ 15 of shipping. Nothing changes for smaller orders.
- check: in the project folder, see that `frete(100)` returns `0` and `frete(99.99)` still returns `15`:
  `node -e "import('./src/frete.js').then(({ frete }) => console.log(frete(100), frete(99.99)))"` prints `0 15`.

## Scope

- files: src/frete.js
- risk: money
