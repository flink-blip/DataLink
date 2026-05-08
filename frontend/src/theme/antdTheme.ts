import type { ThemeConfig } from 'antd'
import { palette, radius } from './tokens'

export const lightTheme: ThemeConfig = {
  token: {
    colorPrimary: palette.brand[500],
    colorSuccess: palette.success,
    colorWarning: palette.warning,
    colorError: palette.danger,
    colorInfo: palette.info,
    colorBgLayout: palette.surface.bg,
    colorBgContainer: palette.surface.card,
    colorBorder: palette.surface.border,
    colorBorderSecondary: palette.surface.border,
    colorText: palette.surface.text,
    colorTextSecondary: palette.surface.textSecondary,
    colorTextTertiary: palette.surface.textTertiary,
    borderRadius: radius.md,
    borderRadiusLG: radius.lg,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "SF Pro Display", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    controlHeight: 36,
    fontSize: 14,
  },
  components: {
    Layout: {
      bodyBg: palette.surface.bg,
      headerBg: palette.surface.card,
      headerHeight: 56,
      headerPadding: '0 24px',
      siderBg: palette.sidebar.bg,
    },
    Menu: {
      darkItemBg: palette.sidebar.bg,
      darkSubMenuItemBg: palette.sidebar.bg,
      darkItemSelectedBg: palette.sidebar.bgActive,
      darkItemHoverBg: palette.sidebar.bgHover,
      darkItemColor: palette.sidebar.text,
      darkItemSelectedColor: palette.sidebar.textActive,
      darkItemHoverColor: palette.sidebar.textActive,
      itemBorderRadius: 8,
      itemMarginInline: 8,
      itemHeight: 38,
    },
    Button: {
      borderRadius: 8,
      controlHeight: 36,
      fontWeight: 500,
    },
    Card: {
      borderRadiusLG: radius.lg,
      paddingLG: 20,
    },
    Table: {
      headerBg: '#fafbfd',
      headerColor: palette.surface.textSecondary,
      cellPaddingBlock: 10,
      cellPaddingInline: 12,
      borderColor: palette.surface.border,
    },
    Tag: {
      borderRadiusSM: 4,
    },
    Input: {
      borderRadius: 8,
      controlHeight: 36,
    },
  },
}
