// ============================================
// 模拟数据库和工具函数
// ============================================

const db = {
    getVideos: function({ query }) {
        console.log('🔍 搜索关键词:', query);
        return [
            { id: 1, name: '风景视频.mp4', duration: 120, size: 100 },
            { id: 2, name: '美食视频.mp4', duration: 60, size: 80 },
            { id: 3, name: '旅行视频.mp4', duration: 180, size: 150 }
        ];
    }
};
let a = db.getVideos
.filter(video => video.duration > 60)
console.log(a);
function buildVideoItem(video) {
    return {
        name: video.name,
        duration: video.duration,
        size: video.size
    };
}

// ============================================
// 示例 1: ✅ 正确 - 函数调用后换行链式调用
// ============================================
console.log('\n========== 示例 1: 正确写法 ==========');

const keyword = '视频';
const videos = db.getVideos({ query: keyword })
    .map(video => ({
        ...buildVideoItem(video),
        kind: 'video',
        duration_minutes: Math.round(video.duration / 60)
    }))
    .filter(video => video.duration > 60);

console.log('✅ 结果:', JSON.stringify(videos, null, 2));

// ============================================
// 示例 2: ❌ 错误 - 忘记调用函数
// ============================================
console.log('\n========== 示例 2: 错误写法 ==========');

try {
    // ❌ db.getVideos 没加 ()，是函数引用不是数组
    const wrong = db.getVideos
        .map(video => ({ ...buildVideoItem(video), kind: 'video' }));
    // 这行不会执行，因为上面会报错
    console.log(wrong);
} catch (error) {
    console.log('❌ 报错:', error.message);
}

// ============================================
// 示例 3: ✅ 正确 - 变量指向数组
// ============================================
console.log('\n========== 示例 3: 变量指向数组 ==========');

const videoList = db.getVideos({ query: '风景' });
const result = videoList
    .filter(v => v.duration > 30)
    .map(v => v.name);

console.log('✅ 结果:', result);

// ============================================
// 示例 4: ❌ 错误 - 变量不是数组
// ============================================
console.log('\n========== 示例 4: 变量不是数组 ==========');

const notArray = 123;
try {
    const wrong2 = notArray
        .toString();  // 数字有 toString 方法，不会报错
    console.log('✅ 数字可以调用 toString:', wrong2);
} catch (error) {
    console.log('❌ 报错:', error.message);
}

// 但如果是 undefined
const notArray2 = undefined;
try {
    const wrong3 = notArray2
        .toString();
    console.log(wrong3);
} catch (error) {
    console.log('❌ undefined 报错:', error.message);
}

// ============================================
// 示例 5: ✅ 正确 - 数组直接量
// ============================================
console.log('\n========== 示例 5: 数组直接量 ==========');

const numbers = [1, 2, 3, 4, 5]
    .filter(n => n > 2)
    .map(n => n * 10);

console.log('✅ 结果:', numbers);

// ============================================
// 示例 6: 对比两种链式调用
// ============================================
console.log('\n========== 示例 6: 对比 ==========');

// 方式 1: 函数调用后链式 (✅)
console.log('方式1: db.getVideos().map()');
const way1 = db.getVideos({ query: 'test' })
    .map(v => v.name);
console.log('  ✅ 结果:', way1);

// 方式 2: 变量引用后链式 (❌)
console.log('方式2: db.getVideos.map() - 忘记调用');
try {
    const way2 = db.getVideos
        .map(v => v.name);
    console.log(way2);
} catch (error) {
    console.log('  ❌ 报错:', error.message);
}

// 方式 3: 先保存到变量再调用 (✅)
console.log('方式3: const list = db.getVideos(); list.map()');
const list = db.getVideos({ query: 'test' });
const way3 = list
    .map(v => v.name);
console.log('  ✅ 结果:', way3);

// ============================================
// 总结
// ============================================
console.log('\n========== 总结 ==========');
console.log('✅ 可以换行链式调用:');
console.log('   - db.getVideos().map()      (函数调用)');
console.log('   - [1,2,3].map()            (数组直接量)');
console.log('   - array.map()              (变量是数组)');
console.log('   - obj.prop.map()           (属性是数组)');
console.log('');
console.log('❌ 不可以换行链式调用:');
console.log('   - db.getVideos.map()       (忘记调用)');
console.log('   - someFunction.map()       (函数引用)');
console.log('   - undefined.map()          (值是 undefined)');