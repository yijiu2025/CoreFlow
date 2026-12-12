
    /**
     * 1. 封面数据源 (可轻松替换为您的专辑、作品集或商品图片数据)
     */
    const COVERS_DATA = [
      {
        title: "Neon Solitude",
        subtitle: "Aether Waves — 2025",
        tag: "SYNTHWAVE",
        gradient: "linear-gradient(135deg, #f43f5e 0%, #881337 100%)",
        pattern: "circles"
      },
      {
        title: "Kyoto Rain",
        subtitle: "Haruka Sato — Lo-Fi Sessions",
        tag: "AMBIENT",
        gradient: "linear-gradient(135deg, #0ea5e9 0%, #1e3a8a 100%)",
        pattern: "waves"
      },
      {
        title: "Solaris Echo",
        subtitle: "Helios Project — Remastered",
        tag: "ELECTRONIC",
        gradient: "linear-gradient(135deg, #f59e0b 0%, #9a3412 100%)",
        pattern: "grid"
      },
      {
        title: "Emerald Forest",
        subtitle: "Nordic Soundscapes",
        tag: "ACOUSTIC",
        gradient: "linear-gradient(135deg, #10b981 0%, #064e3b 100%)",
        pattern: "rings"
      },
      {
        title: "Midnight Horizon",
        subtitle: "Kaito Takahashi — Spatial Audio",
        tag: "DOWNTEMPO",
        gradient: "linear-gradient(135deg, #6366f1 0%, #311042 100%)",
        pattern: "prism"
      },
      {
        title: "Velvet Nebula",
        subtitle: "Luna & The Orbits",
        tag: "DREAM POP",
        gradient: "linear-gradient(135deg, #d946ef 0%, #4c1d95 100%)",
        pattern: "circles"
      },
      {
        title: "Arctic Silence",
        subtitle: "Soren Lindqvist — Piano Works",
        tag: "NEO-CLASSICAL",
        gradient: "linear-gradient(135deg, #64748b 0%, #0f172a 100%)",
        pattern: "waves"
      },
      {
        title: "Cybernetic Bloom",
        subtitle: "VEXA — Digital Archive",
        tag: "IDM / BASS",
        gradient: "linear-gradient(135deg, #ec4899 0%, #3b0764 100%)",
        pattern: "grid"
      },
      {
        title: "Golden Hour",
        subtitle: "Mirage Collective — Vol. IV",
        tag: "CHILLOUT",
        gradient: "linear-gradient(135deg, #eab308 0%, #713f12 100%)",
        pattern: "rings"
      }
    ];

    /**
     * 2. 辅助函数：生成艺术几何 SVG 装饰图案
     */
    function getArtSvg(type) {
      const common = 'class="w-24 h-24 sm:w-28 sm:h-28 text-white/85 drop-shadow-md" viewBox="0 0 100 100" fill="none" stroke="currentColor"';
      switch (type) {
        case 'circles':
          return `<svg ${common} stroke-width="1.5">
            <circle cx="50" cy="50" r="38" stroke-dasharray="4 4"/>
            <circle cx="50" cy="50" r="26" fill="currentColor" fill-opacity="0.15"/>
            <circle cx="50" cy="50" r="12" fill="currentColor"/>
          </svg>`;
        case 'waves':
          return `<svg ${common} stroke-width="2">
            <path d="M10 35 Q 30 15, 50 35 T 90 35" />
            <path d="M10 50 Q 30 30, 50 50 T 90 50" />
            <path d="M10 65 Q 30 45, 50 65 T 90 65" />
          </svg>`;
        case 'grid':
          return `<svg ${common} stroke-width="1.5">
            <rect x="20" y="20" width="60" height="60" rx="8" />
            <line x1="20" y1="40" x2="80" y2="40" />
            <line x1="20" y1="60" x2="80" y2="60" />
            <line x1="40" y1="20" x2="40" y2="80" />
            <line x1="60" y1="20" x2="60" y2="80" />
          </svg>`;
        case 'rings':
          return `<svg ${common} stroke-width="2">
            <circle cx="42" cy="50" r="24" />
            <circle cx="58" cy="50" r="24" />
          </svg>`;
        default: // prism
          return `<svg ${common} stroke-width="1.8">
            <polygon points="50,14 86,78 14,78" fill="currentColor" fill-opacity="0.15"/>
            <line x1="50" y1="14" x2="50" y2="78" />
            <circle cx="50" cy="54" r="9" fill="currentColor"/>
          </svg>`;
      }
    }

    /**
     * 3. CoverFlow 核心控制类 (便于封装与二次开发)
     */
    class CoverFlowController {
      constructor(data) {
        this.data = data;
        // 默认选中中间项
        this.activeIndex = Math.floor(data.length / 2);

        // 3D 变换默认参数
        this.config = {
          rotateY: 52,     // 两侧卡片 Y 轴旋转角度 (deg)
          spacing: 115,    // 相邻卡片横向基础间距 (px)
          centerOffset: 65,// 激活卡片与两侧卡片的额外安全距离 (px)
          zDepth: 150      // 激活卡片向前突出的 Z 轴距离 (px)
        };

        // 缓存 DOM 节点
        this.track = document.getElementById('coverflowTrack');
        this.stage = document.getElementById('stageWrapper');
        this.slider = document.getElementById('progressSlider');
        this.metaTitle = document.getElementById('metaTitle');
        this.metaSubtitle = document.getElementById('metaSubtitle');
        this.metaTag = document.getElementById('metaTag');
        this.metaIndex = document.getElementById('metaIndex');
        this.metaContainer = document.getElementById('metaContainer');

        this.cards = [];
        this.wheelLock = false;
        this.touchStartX = 0;

        this.init();
      }

      init() {
        // 初始化滑块范围
        this.slider.max = this.data.length - 1;
        this.slider.value = this.activeIndex;
        document.getElementById('totalCountLabel').textContent = String(this.data.length).padStart(2, '0');

        // 渲染所有卡片 DOM
        this.renderCards();
        // 首次计算 3D 布局
        this.updateLayout();
        // 绑定所有交互事件
        this.bindEvents();
      }

      renderCards() {
        this.track.innerHTML = '';
        this.cards = this.data.map((item, index) => {
          const card = document.createElement('div');
          card.className = 'cf-item';
          card.dataset.index = index;

          card.innerHTML = `
            <div class="cf-card-inner" style="background: ${item.gradient};">
              <div class="flex items-center justify-between text-white/75 text-[10px] font-semibold tracking-widest uppercase">
                <span>${item.tag}</span>
                <span>#${String(index + 1).padStart(2, '0')}</span>
              </div>

              <div class="flex-1 flex items-center justify-center my-2">
                ${getArtSvg(item.pattern)}
              </div>

              <div class="text-white text-left">
                <div class="text-base sm:text-lg font-bold leading-tight truncate">${item.title}</div>
                <div class="text-xs text-white/75 truncate mt-0.5">${item.subtitle}</div>
              </div>
              <div class="cf-dimmer"></div>
            </div>
          `;

          // 点击任意卡片使其居中激活
          card.addEventListener('click', () => {
            if (this.activeIndex !== index) {
              this.goTo(index);
            }
          });

          this.track.appendChild(card);
          return card;
        });
      }

      /**
       * 核心算法：根据当前 activeIndex 计算每张卡片的 3D 空间变换
       */
      updateLayout() {
        const { rotateY, spacing, centerOffset, zDepth } = this.config;
        // 移动端自动按比例缩小横向间距，避免屏幕溢出
        const isMobile = window.innerWidth < 640;
        const responsiveSpacing = isMobile ? spacing * 0.65 : spacing;
        const responsiveOffset = isMobile ? centerOffset * 0.55 : centerOffset;

        this.cards.forEach((card, index) => {
          const offset = index - this.activeIndex;
          const absOffset = Math.abs(offset);

          let translateX = 0;
          let translateZ = 0;
          let rotY = 0;
          let scale = 1;

          if (offset === 0) {
            // 当前居中激活卡片
            translateX = 0;
            translateZ = zDepth;
            rotY = 0;
            scale = 1.04;
            card.classList.add('is-active');
          } else {
            // 左侧或右侧堆叠卡片
            const sign = Math.sign(offset);
            translateX = offset * responsiveSpacing + sign * responsiveOffset;
            // 越往两侧越向后退，形成纵深阶梯
            translateZ = -absOffset * 35;
            rotY = -sign * rotateY;
            scale = 0.92;
            card.classList.remove('is-active');
          }

          // 层级控制：确保越靠近中心的卡片层级越高
          card.style.zIndex = 100 - absOffset;
          // 距离过远的卡片适当降低透明度以优化视觉聚焦
          card.style.opacity = absOffset > 5 ? 0 : 1;
          card.style.pointerEvents = absOffset > 5 ? 'none' : 'auto';

          // 应用 CSS3 3D 变换
          card.style.transform = `
            translateX(${translateX}px)
            translateZ(${translateZ}px)
            rotateY(${rotY}deg)
            scale(${scale})
          `;
        });

        // 同步更新底部元数据与滑块
        this.updateMetaInfo();
        this.slider.value = this.activeIndex;
      }

      updateMetaInfo() {
        const current = this.data[this.activeIndex];
        this.metaTitle.textContent = current.title;
        this.metaSubtitle.textContent = current.subtitle;
        this.metaTag.textContent = current.tag;
        this.metaIndex.textContent = `${String(this.activeIndex + 1).padStart(2, '0')} / ${String(this.data.length).padStart(2, '0')}`;

        // 触发文字切换微动画
        this.metaContainer.classList.remove('info-animate');
        void this.metaContainer.offsetWidth; // 强制重绘
        this.metaContainer.classList.add('info-animate');
      }

      goTo(index) {
        const clamped = Math.max(0, Math.min(this.data.length - 1, index));
        if (clamped === this.activeIndex) return;
        this.activeIndex = clamped;
        this.updateLayout();
      }

      next() {
        this.goTo(this.activeIndex + 1);
      }

      prev() {
        this.goTo(this.activeIndex - 1);
      }

      bindEvents() {
        // 1. 左右箭头按钮
        document.getElementById('prevBtn').addEventListener('click', () => this.prev());
        document.getElementById('nextBtn').addEventListener('click', () => this.next());

        // 2. 底部滑块拖动
        this.slider.addEventListener('input', (e) => {
          this.goTo(parseInt(e.target.value, 10));
        });

        // 3. 键盘左右方向键控制
        window.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowRight') this.next();
          if (e.key === 'ArrowLeft') this.prev();
        });

        // 4. 鼠标滚轮切换 (带防抖节流，防止一次滚动跳过太多卡片)
        this.stage.addEventListener('wheel', (e) => {
          e.preventDefault();
          if (this.wheelLock) return;

          const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (Math.abs(delta) > 12) {
            this.wheelLock = true;
            if (delta > 0) this.next();
            else this.prev();

            setTimeout(() => {
              this.wheelLock = false;
            }, 220);
          }
        }, { passive: false });

        // 5. 移动端触摸滑动 (Swipe)
        this.stage.addEventListener('touchstart', (e) => {
          this.touchStartX = e.changedTouches[0].screenX;
        }, { passive: true });

        this.stage.addEventListener('touchend', (e) => {
          const touchEndX = e.changedTouches[0].screenX;
          const diff = this.touchStartX - touchEndX;
          if (Math.abs(diff) > 35) {
            if (diff > 0) this.next();
            else this.prev();
          }
        }, { passive: true });

        // 6. 窗口大小变化时重新适配响应式间距
        window.addEventListener('resize', () => this.updateLayout());
      }
    }

    /**
     * 4. 初始化实例与右上角控制面板逻辑
     */
    window.addEventListener('DOMContentLoaded', () => {
      const coverFlow = new CoverFlowController(COVERS_DATA);

      // 主题切换逻辑
      const themeToggleBtn = document.getElementById('themeToggleBtn');
      const iconSun = document.getElementById('iconSun');
      const iconMoon = document.getElementById('iconMoon');
      let isDark = true;

      themeToggleBtn.addEventListener('click', () => {
        isDark = !isDark;
        document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
        iconSun.classList.toggle('hidden', isDark);
        iconMoon.classList.toggle('hidden', !isDark);
      });

      // 参数面板展开/收起
      const settingsToggleBtn = document.getElementById('settingsToggleBtn');
      const settingsPanel = document.getElementById('settingsPanel');
      settingsToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        settingsPanel.classList.toggle('hidden');
      });

      document.addEventListener('click', (e) => {
        if (!settingsPanel.contains(e.target) && !settingsToggleBtn.contains(e.target)) {
          settingsPanel.classList.add('hidden');
        }
      });

      // 实时调节 3D 参数滑块
      const angleRange = document.getElementById('angleRange');
      const spacingRange = document.getElementById('spacingRange');
      const depthRange = document.getElementById('depthRange');

      angleRange.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        coverFlow.config.rotateY = val;
        document.getElementById('angleVal').textContent = `${val}°`;
        coverFlow.updateLayout();
      });

      spacingRange.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        coverFlow.config.spacing = val;
        document.getElementById('spacingVal').textContent = `${val}px`;
        coverFlow.updateLayout();
      });

      depthRange.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        coverFlow.config.zDepth = val;
        document.getElementById('depthVal').textContent = `${val}px`;
        coverFlow.updateLayout();
      });

      // 重置默认参数
      document.getElementById('resetParamsBtn').addEventListener('click', () => {
        coverFlow.config = { rotateY: 52, spacing: 115, centerOffset: 65, zDepth: 150 };
        angleRange.value = 52;
        spacingRange.value = 115;
        depthRange.value = 150;
        document.getElementById('angleVal').textContent = '52°';
        document.getElementById('spacingVal').textContent = '115px';
        document.getElementById('depthVal').textContent = '150px';
        coverFlow.updateLayout();
      });
    });
