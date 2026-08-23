React `createElement` 示例 — 虚拟 DOM 对象
=====================================

示例代码：

```js
const element = React.createElement('div', { className: 'container' },
  React.createElement('h1', null, 'Hello'),
  React.createElement('p', null, 'World')
);

console.log(element);
```

打印出的对象大致如下：

```js
{
  type: 'div',                // 标签名或组件函数
  props: {
    className: 'container',
    children: [               // 子节点是数组
      {
        type: 'h1',
        props: {
          children: 'Hello'   // 文本节点
        }
      },
      {
        type: 'p',
        props: {
          children: 'World'
        }
      }
    ]
  },
  // 可能还包含：key, ref, $$typeof 等内部字段
}
```

说明：

- `React.createElement` 不会直接操作 DOM，它只返回一个普通的 JavaScript 对象——虚拟 DOM 节点，用于描述 UI 结构。
- 这些对象会被 React 的渲染/协调逻辑（reconciliation）遍历、比较并最终映射为最小化的真实 DOM 更新。
