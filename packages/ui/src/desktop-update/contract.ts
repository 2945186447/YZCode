/**
 * desktop-update-ui 对外契约：调用方要想正确调用就必须知道的一切都写在这里；其余对外不可见。
 * 每个方法注释写清：前置/后置条件、幂等性、发出哪些事件、是否等待持久化。
 */
export interface DesktopUpdateButtonProps {
  /** 调用方声明桌面环境；沿用已有产品身份与更新策略。 */
  isDesktop?: boolean;
  className?: string;
}
