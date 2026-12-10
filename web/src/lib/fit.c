#include <math.h>
#include <stddef.h>
#include <stdlib.h>

/*
 * History uses a shifted exponential. The current curve replaces its heavy end
 * by a tangent.
 */
enum { JOIN_SECONDS = 70, INITIAL_TAU = 120, WINDOW = 60 };

typedef struct {
    double load, hold, weight;
} Point;

typedef struct {
    double cmf, slope, r_squared, join, tail;
} Curve;

typedef struct {
    double weight, mean_load, load_variance;
} LoadStats;

/* Profile out the two linear coefficients for each trial time constant.
 * Golub & Pereyra (1973), https://doi.org/10.1137/0710036 .
 * The predictor -tau*expm1(-t/tau) approaches t for a slow exponential.
 */
static double profile(const Point *points, size_t count, LoadStats stats,
                      double tau, int tangent, Curve *curve)
{
    double x[WINDOW], mean_x = 0;
    const double join_x = -tau * expm1(-JOIN_SECONDS / tau);
    const double join_derivative = exp(-JOIN_SECONDS / tau);
    for (size_t i = 0; i < count; ++i) {
        const double t = points[i].hold;
        x[i] = tangent && t < JOIN_SECONDS ? join_x + (t-JOIN_SECONDS)*join_derivative
                                            : -tau * expm1(-t / tau);
        mean_x += points[i].weight * x[i];
    }
    mean_x /= stats.weight;
    double covariance = 0, variance = 0;
    for (size_t i = 0; i < count; ++i) {
        x[i] -= mean_x;
        covariance += points[i].weight * x[i] * (points[i].load - stats.mean_load);
        variance += points[i].weight * x[i] * x[i];
    }
    if (!(covariance < 0 && variance > 0)) return INFINITY;
    const double slope0 = covariance / variance;
    const double slope = slope0 * join_derivative;
    const double at_join = stats.mean_load + slope0 * (join_x - mean_x);
    const double cmf = at_join - slope * JOIN_SECONDS;
    if (!(slope < 0 && cmf > 0 && isfinite(slope) && isfinite(cmf))) return INFINITY;

    double error = 0;
    for (size_t i = 0; i < count; ++i) {
        const double residual = (points[i].load - stats.mean_load) - slope0 * x[i];
        error += points[i].weight * residual * residual;
    }
    if (curve) *curve = (Curve){cmf, slope, 1 - error / stats.load_variance, JOIN_SECONDS, tau};
    return error;
}

static int least_squares(const Point *points, size_t count, int tangent, Curve *result)
{
    if (!points || !result || count < 4 || count > WINDOW) return 0;
    LoadStats stats = {0};
    double second_time = points[0].hold;
    int has_third_time = 0;
    for (size_t i = 0; i < count; ++i) {
        const Point p = points[i];
        if (!(isfinite(p.weight) && p.weight > 0 && isfinite(p.hold) && p.hold >= 0
              && isfinite(p.load) && p.load > 0)) return 0;
        stats.weight += p.weight;
        stats.mean_load += p.weight * (p.load - points[0].load);
        if (p.hold != points[0].hold) {
            if (second_time == points[0].hold) second_time = p.hold;
            else if (p.hold != second_time) has_third_time = 1;
        }
    }
    if (!(stats.weight > 0 && isfinite(stats.weight))) return 0;
    stats.mean_load = points[0].load + stats.mean_load / stats.weight;
    for (size_t i = 0; i < count; ++i) {
        const double centered = points[i].load - stats.mean_load;
        stats.load_variance += points[i].weight * centered * centered;
    }
    if (!(stats.load_variance > 0 && isfinite(stats.load_variance))) return 0;
    if (!has_third_time) {
        if (second_time == points[0].hold) return 0;
        return isfinite(profile(points, count, stats, INITIAL_TAU, tangent, result));
    }

    /* Bracket the lowest sampled residual on a logarithmic grid. Bounds are
     * numerical conventions. They also keep sparse onboarding fits finite. */
    const double smallest = INITIAL_TAU / 16.0, largest = INITIAL_TAU * 16.0;
    double best = INFINITY, best_tau = INITIAL_TAU;
    for (double tau = smallest; tau <= largest; tau *= 2) {
        const double error = profile(points, count, stats, tau, tangent, NULL);
        if (error < best) {
            best = error;
            best_tau = tau;
        }
    }
    if (!isfinite(best)) return 0;
    double lo = fmax(smallest, best_tau / 2), hi = fmin(largest, best_tau * 2);
    const double ratio = (sqrt(5.0) - 1) / 2;
    double a = hi - ratio * (hi - lo), b = lo + ratio * (hi - lo);
    double fa = profile(points, count, stats, a, tangent, NULL), fb = profile(points, count, stats, b, tangent, NULL);
    while (hi - lo > 1e-7 * best_tau) {
        if (fa <= fb) {
            hi = b; b = a; fb = fa;
            a = hi - ratio * (hi - lo);
            fa = profile(points, count, stats, a, tangent, NULL);
        } else {
            lo = a; a = b; fa = fb;
            b = lo + ratio * (hi - lo);
            fb = profile(points, count, stats, b, tangent, NULL);
        }
    }
    const double tau = fmin(fa, fb) < best ? (fa <= fb ? a : b) : best_tau;
    return isfinite(profile(points, count, stats, tau, tangent, result));
}

int fit_curve(const Point *points, size_t count, Curve *result)
{
    return least_squares(points, count, 0, result);
}

static int compare_double(const void *left, const void *right)
{
    const double a = *(const double *)left, b = *(const double *)right;
    return (a > b) - (a < b);
}

static double median(double *values, size_t count)
{
    qsort(values, count, sizeof(*values), compare_double);
    return 0.5 * values[(count - 1) / 2] + 0.5 * values[count / 2];
}

static double residual(Point p, Curve c)
{
    const double displacement = c.join - c.tail * expm1((c.join - p.hold) / c.tail);
    return (p.load - c.cmf) - c.slope * displacement;
}

/* Estimate session coefficients using Huber loss at fixed scale, in pounds.
 * At residual r, IRLS multiplies the recency weight by min(1, delta/|r|).
 * Huber (1964), https://doi.org/10.1214/aoms/1177703732 .
 * It starts from fit_curve, the ordinary least-squares estimate.
 */
int fit_sessions(const Point *points, size_t count, Curve *result)
{
    if (!fit_curve(points, count, result)) return 0;
    double deviations[WINDOW], max_load = 0, total_weight = 0, mean_load = 0;
    for (size_t i = 0; i < count; ++i) {
        deviations[i] = residual(points[i], *result);
        max_load = fmax(max_load, points[i].load);
        total_weight += points[i].weight;
        mean_load += points[i].weight * (points[i].load - points[0].load);
    }
    mean_load = points[0].load + mean_load / total_weight;
    const double center = median(deviations, count);
    for (size_t i = 0; i < count; ++i) deviations[i] = fabs(deviations[i] - center);
    const double delta = fmax(1e-9 * max_load, 1.345 * 1.4826 * median(deviations, count));

    double variance = 0;
    for (size_t i = 0; i < count; ++i) {
        const double diff = points[i].load - mean_load;
        variance += points[i].weight * diff * diff;
    }

    Point weighted[WINDOW];
    Curve candidate = *result;
    double prior_loss = INFINITY;
    for (int iteration = 0; iteration <= 64; ++iteration) {
        double loss = 0, raw_error = 0;
        int clipped = 0;
        for (size_t i = 0; i < count; ++i) {
            const Point p = points[i];
            const double r = residual(p, candidate), magnitude = fabs(r);
            weighted[i] = p;
            if (magnitude > delta) {
                weighted[i].weight *= delta / magnitude;
                loss += p.weight * delta * (2 * magnitude - delta);
                clipped = 1;
            } else {
                loss += p.weight * r * r;
            }
            raw_error += p.weight * r * r;
        }
        if (!isfinite(loss) || loss > prior_loss) break;
        candidate.r_squared = 1 - raw_error / variance;  /* original observation weights */
        *result = candidate;
        if (!clipped || (isfinite(prior_loss) && prior_loss - loss <= 1e-10 * prior_loss)) break;
        prior_loss = loss;
        if (iteration == 64 || !fit_curve(weighted, count, &candidate)) break;
    }
    return 1;
}
