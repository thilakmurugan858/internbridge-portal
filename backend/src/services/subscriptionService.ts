import mongoose from 'mongoose';
import { Subscription, ISubscription } from '../models/Subscription';
import { SubscriptionHistory } from '../models/SubscriptionHistory';
import { SUBSCRIPTION_PLANS, PlanKey, addCalendarMonthUTC } from '../config/subscriptionPlans';

export const QUOTA_EXCEEDED_MESSAGE =
  'You have reached your monthly internship application limit. Upgrade your subscription or wait until your next billing cycle.';

export class SubscriptionService {
  /**
   * Retrieves the user's subscription, initializing a FREE plan if none exists,
   * and automatically transitioning expired cycles or scheduled downgrades.
   */
  static async getOrCreateActiveSubscription(
    userId: string | mongoose.Types.ObjectId
  ): Promise<ISubscription> {
    const uid = new mongoose.Types.ObjectId(userId.toString());
    const now = new Date();

    let sub = await Subscription.findOne({ userId: uid });

    if (!sub) {
      const cycleStart = now;
      const cycleEnd = addCalendarMonthUTC(cycleStart);
      sub = await Subscription.create({
        userId: uid,
        plan: 'FREE',
        status: 'ACTIVE',
        cycleStart,
        cycleEnd,
        applicationLimit: SUBSCRIPTION_PLANS.FREE.applicationLimit,
        applicationsUsed: 0,
        scheduledDowngradePlan: null,
        cancelAtPeriodEnd: false,
      });

      await SubscriptionHistory.create({
        userId: uid,
        previousPlan: null,
        newPlan: 'FREE',
        eventType: 'INITIALIZED_FREE',
        cycleStart,
        cycleEnd,
        status: 'ACTIVE',
        note: 'Default Free plan initialized',
      });

      return sub;
    }

    // Check if current billing cycle has expired
    if (sub.cycleEnd <= now) {
      const previousPlan = sub.plan;
      let nextPlan: PlanKey = 'FREE';
      let eventType: 'DOWNGRADE_APPLIED' | 'EXPIRED_TO_FREE' = 'EXPIRED_TO_FREE';

      if (sub.scheduledDowngradePlan) {
        nextPlan = sub.scheduledDowngradePlan;
        eventType = 'DOWNGRADE_APPLIED';
      } else if (previousPlan === 'FREE') {
        nextPlan = 'FREE';
        eventType = 'EXPIRED_TO_FREE';
      }

      const newCycleStart = now;
      const newCycleEnd = addCalendarMonthUTC(newCycleStart);
      const planConfig = SUBSCRIPTION_PLANS[nextPlan];

      sub.plan = nextPlan;
      sub.status = 'ACTIVE';
      sub.cycleStart = newCycleStart;
      sub.cycleEnd = newCycleEnd;
      sub.applicationLimit = planConfig.applicationLimit;
      sub.applicationsUsed = 0;
      sub.scheduledDowngradePlan = null;
      sub.cancelAtPeriodEnd = false;
      await sub.save();

      await SubscriptionHistory.create({
        userId: uid,
        previousPlan,
        newPlan: nextPlan,
        eventType,
        cycleStart: newCycleStart,
        cycleEnd: newCycleEnd,
        status: 'ACTIVE',
        note:
          eventType === 'DOWNGRADE_APPLIED'
            ? `Scheduled downgrade from ${previousPlan} to ${nextPlan} applied`
            : `Cycle expired; transitioned to ${nextPlan} plan`,
      });
    }

    return sub;
  }

  /**
   * Atomically checks and consumes 1 internship application quota unit.
   * Prevents concurrent requests from bypassing monthly limits.
   */
  static async consumeApplicationQuota(
    userId: string | mongoose.Types.ObjectId
  ): Promise<{ allowed: boolean; subscription: ISubscription; message?: string }> {
    const sub = await this.getOrCreateActiveSubscription(userId);

    // Unlimited (Gold)
    if (sub.applicationLimit === null) {
      const updated = await Subscription.findOneAndUpdate(
        { _id: sub._id },
        { $inc: { applicationsUsed: 1 } },
        { new: true }
      );
      return { allowed: true, subscription: updated || sub };
    }

    // Atomic conditional increment: only succeeds if applicationsUsed < applicationLimit
    const updated = await Subscription.findOneAndUpdate(
      {
        _id: sub._id,
        applicationsUsed: { $lt: sub.applicationLimit },
      },
      { $inc: { applicationsUsed: 1 } },
      { new: true }
    );

    if (!updated) {
      return {
        allowed: false,
        subscription: sub,
        message: QUOTA_EXCEEDED_MESSAGE,
      };
    }

    return { allowed: true, subscription: updated };
  }
}
