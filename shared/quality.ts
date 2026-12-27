// 解析状态：缺省或 'worked' = 解析完整；'pending' = 还没有解析；其他 = 待核对，不计入客观题答对率
export const checkFirst = (item: { solutionStatus?: string }) => !!item.solutionStatus && item.solutionStatus !== 'worked';
