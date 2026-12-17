const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
/** Eixo dos gráficos: 0, 850, 1,2 mil, 15 mil */
export const axis = (v: number) => (Math.abs(v) < 1000 ? String(Math.round(v)) : compact.format(v))
