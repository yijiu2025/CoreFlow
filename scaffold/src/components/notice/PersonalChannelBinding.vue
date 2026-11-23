<script setup lang="ts">
/**
 * 个人渠道绑定卡片（飞书群机器人 / 通用 Webhook 共用）
 *
 * 地址只在「绑定」表单里以密码框输入一次：服务端只回传掩码 `targetMasked`，
 * 本组件既不保存明文也不把掩码塞回输入框，避免把密钥暴露在页面源码里。
 *
 * 绑定 / 解绑 / 测试 / 启用切换都是真实接口调用；失败只弹 toast、不回退本地状态，
 * 由父级重新拉取绑定列表决定最终显示，绝不让界面「看起来成功了」。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { ref } from 'vue';
import { Bot, Link2, Send, Trash2, Webhook } from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import { useToastStore } from '@/stores/toast';
import {
  deleteUserChannel,
  saveUserChannel,
  setUserChannelEnabled,
  testUserChannel,
  type PersonalBindingChannel,
  type UserChannelRow
} from '@/api/notice-center';

const props = withDefaults(
  defineProps<{
    channel: PersonalBindingChannel;
    title: string;
    description: string;
    /** 父级拉取的绑定行；null 表示尚未绑定 */
    binding: UserChannelRow | null;
    compact?: boolean;
    addressLabel?: string;
    targetPlaceholder?: string;
    bindButtonText?: string;
  }>(),
  {
    compact: false,
    addressLabel: 'Webhook 地址',
    targetPlaceholder: 'https://open.feishu.cn/...',
    bindButtonText: '绑定机器人'
  }
);

const emit = defineEmits<{ (e: 'changed'): void }>();
const toast = useToastStore();

const showForm = ref(false);
const formLabel = ref('');
const formTarget = ref('');
const saving = ref(false);
const testing = ref(false);
const toggling = ref(false);
const unbinding = ref(false);
const confirmUnbind = ref(false);

function openForm(): void {
  showForm.value = true;
}

function closeForm(): void {
  showForm.value = false;
  formLabel.value = '';
  formTarget.value = '';
}

/** 绑定：明文地址只在这次请求里出现 */
async function submitBind(): Promise<void> {
  const label = formLabel.value.trim();
  const target = formTarget.value.trim();
  if (!label || !target) {
    toast.push('请填写名称和地址', 'info');
    return;
  }
  saving.value = true;
  try {
    await saveUserChannel({ channel: props.channel, label, target });
    toast.push(`${props.title}已绑定`);
    closeForm();
    emit('changed');
  } catch (err) {
    toast.pushError(err, `${props.title}绑定失败`);
  } finally {
    saving.value = false;
  }
}

/** 启用 / 暂停：失败时开关保持原样（受 binding.enabled 控制） */
async function toggle(enabled: boolean): Promise<void> {
  if (toggling.value) return;
  toggling.value = true;
  try {
    await setUserChannelEnabled(props.channel, enabled);
    toast.push(enabled ? `${props.title}已启用` : `${props.title}已暂停`);
    emit('changed');
  } catch (err) {
    toast.pushError(err, '状态更新失败');
  } finally {
    toggling.value = false;
  }
}

/** 发送测试通知 */
async function test(): Promise<void> {
  if (testing.value) return;
  testing.value = true;
  try {
    await testUserChannel(props.channel);
    toast.push('测试通知已发送，请到对应群/地址查看');
  } catch (err) {
    toast.pushError(err, '测试发送失败');
  } finally {
    testing.value = false;
  }
}

/** 解绑：两步确认，避免误触后无法恢复掩码地址 */
async function unbind(): Promise<void> {
  if (unbinding.value) return;
  if (!confirmUnbind.value) {
    confirmUnbind.value = true;
    return;
  }
  unbinding.value = true;
  try {
    await deleteUserChannel(props.channel);
    toast.push(`${props.title}已解绑`);
    confirmUnbind.value = false;
    emit('changed');
  } catch (err) {
    toast.pushError(err, '解绑失败');
  } finally {
    unbinding.value = false;
  }
}
</script>

<template>
  <div class="pcb" :class="{ 'pcb--compact': compact }">
    <div class="pcb__head">
      <span class="pcb__icon" aria-hidden="true">
        <Bot v-if="channel === 'feishu'" :size="18" />
        <Webhook v-else :size="18" />
      </span>
      <div class="pcb__heading">
        <div class="pcb__title">
          {{ title }}
          <span v-if="!binding" class="tag tag--off">未绑定</span>
          <span v-else class="tag" :class="binding.enabled ? 'tag--ok' : 'tag--off'">
            {{ binding.enabled ? '已启用' : '已暂停' }}
          </span>
        </div>
        <p class="pcb__desc">{{ description }}</p>
      </div>
    </div>

    <!-- 未绑定：先给说明，点按钮才展开表单（避免三张卡片一进来就是一堆输入框） -->
    <template v-if="!binding">
      <!--
        飞书通知走"群自定义机器人 Webhook"，不涉及 OAuth 授权码绑定。
        这里只讲清楚地址从哪来，避免把用户引到无关的第三方账号授权页。
      -->
      <div v-if="channel === 'feishu'" class="pcb__oauth-guide">
        <p>不用翻文档：在飞书群「设置 → 群机器人 → 添加自定义机器人」里复制 Webhook 地址，粘贴到下面即可。</p>
        <p class="pcb__guide-note">这里不需要 OAuth 授权，也不要填 App ID / App Secret。</p>
      </div>
      <button v-if="!showForm" class="btn btn--sm" type="button" @click="openForm">
        <Link2 :size="14" /> {{ bindButtonText }}
      </button>
      <form v-else class="pcb__form" @submit.prevent="submitBind">
        <label class="field">
          <span class="field__label">名称</span>
          <input
            v-model="formLabel"
            class="input"
            type="text"
            maxlength="40"
            autocomplete="off"
            placeholder="例如：产品通知群"
            required
          />
        </label>
        <label class="field">
          <span class="field__label">{{ addressLabel }}</span>
          <input
            v-model="formTarget"
            class="input"
            type="password"
            autocomplete="new-password"
            :placeholder="targetPlaceholder"
            required
          />
          <span class="field__hint">地址仅用于发送通知，不会在页面上回显明文。</span>
        </label>
        <div class="pcb__form-actions">
          <button class="btn btn--primary btn--sm" type="submit" :disabled="saving">
            {{ saving ? '绑定中…' : '确认绑定' }}
          </button>
          <button class="btn btn--ghost btn--sm" type="button" :disabled="saving" @click="closeForm">取消</button>
        </div>
      </form>
    </template>

    <!-- 已绑定：只显示掩码地址，绝不回填明文 -->
    <template v-else>
      <div class="pcb__bound">
        <div class="pcb__bound-row">
          <span class="pcb__bound-key">名称</span>
          <span class="pcb__bound-value">{{ binding.label }}</span>
        </div>
        <div class="pcb__bound-row">
          <span class="pcb__bound-key">地址</span>
          <span class="pcb__bound-value mono pcb__masked">{{ binding.targetMasked }}</span>
        </div>
        <div class="pcb__bound-row">
          <span class="pcb__bound-key">启用</span>
          <AppSwitch
            :model-value="binding.enabled"
            :label="`${title}启用状态`"
            :disabled="toggling"
            @update:model-value="toggle"
          />
          <span class="pcb__bound-state">{{ binding.enabled ? '已启用' : '已暂停' }}</span>
        </div>
      </div>
      <div class="pcb__actions">
        <button class="btn btn--sm" type="button" :disabled="testing || toggling || unbinding" @click="test">
          <Send :size="14" /> {{ testing ? '发送中…' : '发送测试' }}
        </button>
        <button v-if="confirmUnbind" class="btn btn--sm" type="button" :disabled="unbinding" @click="confirmUnbind = false">
          取消
        </button>
        <button class="btn btn--ghost btn--sm" type="button" :disabled="testing || toggling || unbinding" @click="unbind">
          <Trash2 :size="14" /> {{ unbinding ? '解绑中…' : confirmUnbind ? '确认解绑？' : '解绑' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.pcb {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.pcb__head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.pcb__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
  color: var(--mauth-primary);
}

.pcb__heading {
  min-width: 0;
}

.pcb__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 650;
}

.pcb__title .tag {
  height: 20px;
  font-size: 11px;
}

.pcb__desc {
  margin: 4px 0 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.pcb__oauth-guide {
  padding: 8px 10px;
  border-left: 2px solid var(--mauth-primary);
  border-radius: 0 var(--mauth-radius-xs) var(--mauth-radius-xs) 0;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.pcb__oauth-guide p {
  margin: 0 0 4px;
}

.pcb__guide-note {
  opacity: 0.75;
}

.pcb__form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pcb__form .input {
  width: 100%;
}

.pcb__form-actions {
  display: flex;
  gap: 8px;
}

.pcb__bound {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pcb__bound-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12.5px;
}

.pcb__bound-key {
  flex: none;
  width: 32px;
  color: var(--mauth-text-faint);
}

.pcb__bound-value {
  min-width: 0;
  overflow-wrap: anywhere;
}

.pcb__masked {
  color: var(--mauth-text-soft);
  font-size: 11.5px;
}

.pcb__bound-state {
  color: var(--mauth-text-soft);
  font-size: 11.5px;
}

.pcb__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pcb--compact .pcb__desc {
  font-size: 11.5px;
}
</style>
