// 验证：scoped 样式挂在「单根子组件」根节点 + Teleport 目标节点上的规则
// 结论：父级 scoped 样式不会进入子组件 Teleport 出的内容（即使子组件根是 Teleport）
