import { apiClient, unwrap } from './client';

export type MissionKey = 'read' | 'listen' | 'comment' | 'follow' | 'rate' | 'favorite' | 'art';

export interface RewardsStatus {
    enabled: boolean;
    day: string;
    bonusBalance: number;
    checkIn: {
        checkedInToday: boolean;
        todayReward: number | null;
        streak: number;
        nextReward: number;
        schedule: number[];
    };
    missions: {
        key: MissionKey;
        label: string;
        target: number;
        progress: number;
        reward: number;
        claimed: boolean;
    }[];
    referral: {
        enabled: boolean;
        code: string | null;
        rewardReferrer: number;
        rewardReferee: number;
        invitedCount: number;
        rewardedCount: number;
    };
}

export const RewardsApi = {
    async getStatus(): Promise<RewardsStatus> {
        return unwrap<RewardsStatus>(await apiClient.get('/rewards/status'));
    },
    async checkIn(): Promise<{ streak: number; reward: number }> {
        return unwrap(await apiClient.post('/rewards/check-in'));
    },
    async claimMission(key: MissionKey): Promise<{ reward: number }> {
        return unwrap(await apiClient.post(`/rewards/missions/${key}/claim`));
    },
    async getReferralCode(): Promise<{ code: string }> {
        return unwrap(await apiClient.post('/rewards/referral/code'));
    },
    async attachReferrer(code: string): Promise<{ attached: boolean }> {
        return unwrap(await apiClient.post('/rewards/referral/attach', { code }));
    },
    async redeemGiftCode(code: string): Promise<{ reward: number }> {
        return unwrap(await apiClient.post('/rewards/gift-code/redeem', { code }));
    },
};
