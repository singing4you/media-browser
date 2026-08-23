React: JSX → 虚拟 DOM → 真实 DOM（简要流程）
=========================================

步骤 1 — 写 JSX

```jsx
<App>
  <Header />
  <Content />
</App>
```

步骤 2 — 编译为 createElement 调用

```js
React.createElement(App, null,
  React.createElement(Header, null),
  React.createElement(Content, null)
)
```

说明：这是在创建一棵树。每个根节点有多个分支。根节点和嵌套子节点都是 `createElement` 生成的对象。

步骤 3 — 执行 `createElement`，生成虚拟 DOM 对象

```js
{
  type: App,
  props: {
    children: [
      { type: Header, props: {} },
      { type: Content, props: {} }
    ]
  }
}
```

步骤 4 — React 递归遍历这棵树

- 遇到 `type` 是函数（组件） → 执行该函数，展开成更深的子树
- 遇到 `type` 是字符串（例如 `'div'`） → 创建真实 DOM 元素

步骤 5 — 生成完整虚拟 DOM 树（示例）

```js
{
  type: 'div',
  props: {
    children: [
      { type: 'h1', props: { children: '标题' } },
      { type: 'p', props: { children: '内容' } }
    ]
  }
}
```

步骤 6 — 根据虚拟 DOM 创建真实 DOM 节点

```html
<div>
  <h1>标题</h1>
  <p>内容</p>
</div>
```

步骤 7 — 挂载到 root 容器

```js
document.getElementById('root').appendChild(真实DOM树)
```

要点总结：
- JSX 是语法糖，最终被编译成 `React.createElement` 的调用。
- `createElement` 的执行产出是描述 UI 的“虚拟 DOM”对象树。
- React 通过遍历和对比（diff/reconciliation）将虚拟 DOM 转换为最小变更的真实 DOM 操作并挂载。
