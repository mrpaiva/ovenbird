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

- title: Frete grátis a partir de R$ 100
- changes: Quem compra exatamente R$ 100 deixa de pagar os R$ 15 de frete. Abaixo disso nada muda.
- check: em `src/frete.js`, veja que `frete(100)` devolve `0` e que `frete(99.99)` continua devolvendo `15`:
  `node -e "import('./src/frete.js').then(({ frete }) => console.log(frete(100), frete(99.99)))"` imprime `0 15`.
