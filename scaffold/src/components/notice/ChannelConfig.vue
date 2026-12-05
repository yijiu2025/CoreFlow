<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

import { computed, onMounted, ref } from 'vue';
import { Info, MailCheck } from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import { useNoticeConfig } from '@/composables/useNoticeConfig';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';

const toast = useToastStore();
const auth = useAuthStore();
const canConfigUpdate = computed(() => auth.hasPermission('notice:config:update'));

const {
  channels, activeChannel, configForm, configLoading, savingConfig,
  loadChannels, loadConfig
} = useNoticeConfig();

const activeChannelMeta = computed(() =>
  channels.value.find(channel => channel.id === activeChannel.value) || null
);

const testTarget = ref('');
const testing = ref(false);

function fieldValue(key: string): string {
  const value = configForm[key];
  return value === null || value === undefined ? '' : String(value);
}

function setField(key: string, value: string | boolean): void {
  configForm[key] = value;
}

async function selectChannel(id: string): Promise<void> {
  if (activeChannel.value === id) return;
  activeChannel.value = id;
  for (const key of Object.keys(configForm)) delete configForm[key];
  await loadConfig(id);
}

async function saveConfig(): Promise<void> {
  savingConfig.value = true;
  try {
    const { saveNoticeChannelConfig } = await import('@/api/notice-center');
    await saveNoticeChannelConfig(activeChannel.value, { ...configForm });
    toast.push('配置已保存');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('保存失败'));
  } finally {
    savingConfig.value = false;
  }
}

async function sendTest(): Promise<void> {
  const email = testTarget.value.trim();
  if (!email) {
    toast.push('请填写接收测试邮件的邮箱');
    return;
  }
  testing.value = true;
  try {
    const { testNoticeEmail } = await import('@/api/notice-center');
    await testNoticeEmail(email);
    toast.push('测试邮件已发出，请查收');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('发送失败'));
  } finally {
    testing.value = false;
  }
}

onMounted(async () => {
  if (channels.value.length === 0) await loadChannels();
  if (canConfigUpdate.value || auth.hasPermission('notice:config:read')) await loadConfig(activeChannel.value);
});

async function refresh(): Promise<void> {
  await loadChannels(true);
  await loadConfig(activeChannel.value);
}

defineExpose({ refresh });
</script>

<template>
  <section class="panel notice-split">
    <aside class="notice-channels">
      <button
        v-for="channel in channels"
        :key="channel.id"
        class="notice-channel"
        :class="{ 'is-on': channel.id === activeChannel }"
        type="button"
        @click="selectChannel(channel.id)"
      >
        <span class="notice-channel__name">{{ channel.label }}</span>
        <span :class="['tag', channel.implemented ? 'tag--ok' : 'tag--off']">
          {{ channel.implemented ? t('已接入') : t('待接入') }}
        </span>
      </button>
      <p v-if="channels.length === 0" class="notice-channels__empty">{{ t('正在加载渠道…') }}</p>
    </aside>

    <div class="notice-detail">
      <header class="panel__head">
        <span class="panel__title">{{ activeChannelMeta?.label || t('渠道配置') }}</span>
        <span class="notice-note">{{ activeChannelMeta?.description }}</span>
      </header>

      <div class="panel__body">
        <p v-if="configLoading" class="notice-state">{{ t('正在加载配置…') }}</p>

        <div v-else-if="!activeChannelMeta || (activeChannelMeta.fields || []).length === 0" class="notice-channel-empty">
          <div class="table-empty">
            <Info :size="26" aria-hidden="true" />
            <p class="table-empty__title">{{ t('这个渠道无需配置') }}</p>
            <span class="table-empty__sub">
              {{ activeChannel === 'inapp'
                ? t('站内消息直接写入用户的消息中心，不依赖外部账号或密钥，开箱即用。')
                : t('该渠道目前没有可填写的配置项。') }}
            </span>
          </div>
        </div>

        <form v-else class="notice-form" @submit.prevent="saveConfig">
          <div v-for="field in activeChannelMeta?.fields || []" :key="field.key" class="field">
            <span class="field__label">
              {{ field.label }}<span v-if="field.required" class="field__required">*</span>
            </span>

            <AppSwitch
              v-if="field.type === 'boolean'"
              :model-value="Boolean(configForm[field.key])"
              :label="field.label"
              :disabled="!canConfigUpdate"
              @update:model-value="value => setField(field.key, value)"
            />

            <select
              v-else-if="field.type === 'select'"
              class="select"
              :disabled="!canConfigUpdate"
              :value="fieldValue(field.key)"
              :aria-label="field.label"
              @change="setField(field.key, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ t('请选择') }}</option>
              <option v-for="option in field.options || []" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>

            <input
              v-else
              class="input"
              :disabled="!canConfigUpdate"
              :type="field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'"
              :value="fieldValue(field.key)"
              :placeholder="field.placeholder || ''"
              :aria-label="field.label"
              @input="setField(field.key, ($event.target as HTMLInputElement).value)"
            />

            <span v-if="field.hint" class="field__hint">{{ field.hint }}</span>
          </div>

          <div class="notice-form__actions">
            <button v-if="canConfigUpdate" class="btn btn--primary" type="submit" :disabled="savingConfig">{{ t('保存配置') }}</button>
            <span v-if="activeChannelMeta && !activeChannelMeta.implemented" class="notice-warn">
              {{ t('该渠道尚未接入：配置会保存，但发送时按「通道未接入」记失败') }}
            </span>
          </div>
        </form>

        <div v-if="activeChannel === 'email' && canConfigUpdate" class="notice-test">
          <span class="notice-test__title">{{ t('发送测试邮件') }}</span>
          <div class="notice-test__row">
            <input v-model="testTarget" class="input" type="email" :placeholder="t('接收测试邮件的邮箱')" />
            <button class="btn btn--sm" type="button" :disabled="testing" @click="sendTest">
              <MailCheck :size="15" /> {{ t('发送') }}
            </button>
          </div>
          <span class="field__hint">{{ t('使用当前已保存的 SMTP 配置；先保存再测试。') }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.notice-split { display: grid; grid-template-columns: 220px minmax(0, 1fr); overflow: hidden; }
.notice-channels { display: flex; flex-direction: column; gap: 5px; padding: 12px; border-right: 1px solid var(--mauth-border); background: color-mix(in srgb, var(--mauth-surface-2) 42%, var(--mauth-surface)); }
.notice-channel { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 10px 11px; border: 1px solid transparent; border-radius: var(--mauth-radius-sm); background: transparent; color: var(--mauth-text-mid); font: inherit; font-size: 13px; text-align: left; cursor: pointer; transition: background .15s ease, border-color .15s ease; }
.notice-channel:hover { background: var(--mauth-hover); }
.notice-channel.is-on { border-color: var(--mauth-border); background: var(--mauth-surface); color: var(--mauth-primary); font-weight: 600; box-shadow: 0 1px 3px rgb(20 34 55 / 5%); }
.notice-channel__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notice-channels__empty { margin: 8px 6px; color: var(--mauth-text-soft); font-size: 12px; }
.notice-detail { min-width: 0; }
.notice-detail > .panel__head { border-top: 0; }
.notice-channel-empty { display: grid; min-height: 220px; place-items: center; }
.notice-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 18px; }
.notice-form > .field { margin: 0; }
.notice-form__actions { display: flex; grid-column: 1 / -1; flex-wrap: wrap; align-items: center; gap: 10px; }
.notice-warn { color: var(--mauth-warning, #996600); font-size: 12px; }
.notice-test { display: flex; flex-direction: column; gap: 8px; margin-top: 22px; padding-top: 16px; border-top: 1px solid var(--mauth-border); }
.notice-test__title { color: var(--mauth-text); font-size: 13px; font-weight: 600; }
.notice-test__row { display: flex; gap: 8px; max-width: 520px; }
.notice-test__row .input { min-width: 0; flex: 1; }
.field__hint { color: var(--mauth-text-soft); font-size: 11px; line-height: 1.5; }
@media (max-width: 860px) {
  .notice-split { grid-template-columns: 1fr; }
  .notice-channels { flex-direction: row; flex-wrap: wrap; border-right: 0; border-bottom: 1px solid var(--mauth-border); }
  .notice-channel { width: auto; }
  .notice-form { grid-template-columns: 1fr; }
}
</style>
