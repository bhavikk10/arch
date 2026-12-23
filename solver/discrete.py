import json, sys, time
from ortools.sat.python import cp_model

def budget_exhausted():
    return dict(solutions=[], statuses=["TIME_BUDGET_EXHAUSTED"])

def solve(data, deadline=None):
    if deadline is not None and time.monotonic() >= deadline:
        return budget_exhausted()
    model = cp_model.CpModel()
    scores = data["scores"]
    if not scores or sum(map(len,scores)) > 10000:
        raise ValueError("Invalid option count")
    groups = []
    terms = []
    for i, row in enumerate(scores):
        group = [model.new_bool_var(f"{i}.{j}") for j in range(len(row))]
        model.add_exactly_one(group)
        groups.append(group)
        terms.extend(round(score * 1000) * v for score,v in zip(row,group))
    for n, (i, a, j, b) in enumerate(data.get("blocked", [])):
        if deadline is not None and n % 128 == 0 and time.monotonic() >= deadline:
            return budget_exhausted()
        model.add(groups[i][a]+groups[j][b] <= 1)
    for i,a in data.get("excluded",[]):
        model.add(groups[i][a] == 0)
    model.maximize(sum(terms))
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    end = time.monotonic()+min(8,max(.1,data.get("seconds",5)))
    if deadline is not None:
        end = min(end, deadline)
        if time.monotonic() >= end:
            return budget_exhausted()
    solutions, statuses = [], []
    for _ in range(min(32,data.get("limit",5))):
        remaining = end-time.monotonic()
        if remaining <= 0:
            break
        solver.parameters.max_time_in_seconds = remaining
        status = solver.solve(model)
        statuses.append(solver.status_name(status))
        if status not in (cp_model.OPTIMAL,cp_model.FEASIBLE):
            break
        indices = [next(i for i,v in enumerate(row) if solver.value(v)) for row in groups]
        solutions.append(indices)
        model.add(sum(row[i] for row,i in zip(groups,indices)) <= len(groups)-1)
    return dict(solutions=solutions,statuses=statuses)

if __name__ == "__main__":
    data=json.load(sys.stdin)
    if "portfolio" in data:
        from portfolio import portfolio
        print(json.dumps(portfolio(data)))
    elif "batch" in data:
        jobs=data["batch"][:24]
        end = time.monotonic() + max(0, min(8, data.get("seconds", 3)))
        results = []
        for i, job in enumerate(jobs):
            now = time.monotonic()
            if now >= end:
                results.append(budget_exhausted())
                continue
            allocation = (end - now) / (len(jobs) - i)
            results.append(solve(job, min(end, now + max(.1, allocation))))
        print(json.dumps(dict(batch=results)))
    else:
        print(json.dumps(solve(data)))
